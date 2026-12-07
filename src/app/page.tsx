import React, { Suspense } from "react";
import { Metadata } from "next";
import Link from "next/link";
import {
  WhatsAppIcon,
  WhatsAppChannelBanner,
} from "@/components/support/WhatsAppSupport";
import {
  getCachedCommunitySnapshot,
  getCachedHomeListings,
  getCachedPlatformMetrics,
  getCachedPublishedGuides,
  getCachedRecentActivity,
  PlatformMetricsSnapshot,
} from "@/lib/cache/publicHomepageCache";
import {
  computeHomeHeroStats,
  formatRelativePulseTime,
  PublicActivityEvent,
  selectSpotlightSquads,
} from "@/lib/home/homepageInsights";
import { countMatchingListingsForWanted } from "@/lib/marketplace/listingFilters";
import { Listing, NewsArticle, Tournament, WantedRequest } from "@/types/database";
import { HeroSpotlightDeck } from "@/components/home/HeroSpotlightDeck";
import { HomeSquadCatalog } from "@/components/home/HomeSquadCatalog";
import { EscrowInteractivePreview } from "@/components/home/EscrowInteractivePreview";
import { LiveActivityPulse } from "@/components/home/LiveActivityPulse";
import { SmartSearchBar } from "@/components/marketplace/SmartSearchBar";
import { RecentlyViewedRow } from "@/components/marketplace/RecentlyViewedRow";
import { QuietAlertOptIn } from "@/components/common/QuietAlertOptIn";
import { GuideBanner } from "@/components/common/GuideBanner";
import { getCategoryLabel } from "@/lib/data/editorialGuides";
import { getButtonClasses } from "@/components/ui/Button";
import { DetailTabLink } from "@/components/ui/DetailTabLink";
import { formatCurrency, getPlatformLabel } from "@/lib/utils";
import {
  ArrowRight,
  Bell,
  BookOpen,
  ChevronDown,
  Clock,
  Lock,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Target,
  Trophy,
} from "lucide-react";

export const revalidate = 30;

export const metadata: Metadata = {
  alternates: {
    canonical: "https://www.efootballmarket.co.ke",
  },
};

/**
 * Streamed async RSC: Live Tournaments, Buyer Squad Requests & Marketplace Tools.
 */
async function CommunityActivitySection() {
  let tournaments: Tournament[] = [];
  let wantedRequests: WantedRequest[] = [];
  let homeListings: Listing[] = [];

  try {
    const [snapshot, homeFeed] = await Promise.all([
      getCachedCommunitySnapshot(),
      getCachedHomeListings(),
    ]);
    tournaments = snapshot.tournaments || [];
    wantedRequests = snapshot.wantedRequests || [];
    homeListings = homeFeed.listings || [];
  } catch {
    // graceful fallback
  }

  const hasActiveTournaments = tournaments.length > 0;
  const hasActiveWanted = wantedRequests.length > 0;

  return (
    <section className="py-8 sm:py-10 border-t border-sx-border">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {hasActiveTournaments || hasActiveWanted ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* Active Tournaments Column */}
            <div className="lg:col-span-6 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-lg font-bold text-sx-ink font-display flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-sx-green-text" />
                  <span>Open 1v1 &amp; Knockout Cups</span>
                </h2>
                <Link
                  href="/tournaments"
                  className="text-xs font-semibold text-sx-green-text hover:underline"
                >
                  All Cups &rarr;
                </Link>
              </div>

              {hasActiveTournaments ? (
                <div className="space-y-2.5">
                  {tournaments.map((t) => (
                    <Link
                      key={t.id}
                      href="/tournaments"
                      className="block rounded-xl bg-sx-subtle border border-sx-border hover:border-sx-green-border p-3.5 sm:p-4 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-bold text-sx-ink truncate">{t.title}</span>
                        <span className="font-mono font-bold text-sx-green-text shrink-0">
                          Prize: {formatCurrency(t.prize_pool_kes, "KES")}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-sx-muted">
                        <span>
                          {t.entry_fee_kes > 0
                            ? `Entry: ${formatCurrency(t.entry_fee_kes, "KES")}`
                            : "Free Entry"}{" "}
                          &middot; {t.registered_count || 0}/{t.max_players} Players
                        </span>
                        <span>Join Bracket &rarr;</span>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl bg-sx-subtle border border-sx-border p-4 space-y-2.5">
                  <p className="text-xs text-sx-muted">
                    No open tournament brackets right now. Get alerted when the next cup opens:
                  </p>
                  <QuietAlertOptIn topic="tournament" compact />
                </div>
              )}
            </div>

            {/* Active Buyer Requests Column */}
            <div className="lg:col-span-6 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-lg font-bold text-sx-ink font-display flex items-center gap-2">
                  <Target className="w-4 h-4 text-sx-amber-text" />
                  <span>Buyer Squad Requests</span>
                </h2>
                <Link
                  href="/wanted"
                  className="text-xs font-semibold text-sx-green-text hover:underline"
                >
                  Wanted Board &rarr;
                </Link>
              </div>

              {hasActiveWanted ? (
                <div className="space-y-2.5">
                  {wantedRequests.map((req) => {
                    const match = countMatchingListingsForWanted(homeListings, req);
                    return (
                      <div
                        key={req.id}
                        className="rounded-xl bg-sx-subtle border border-sx-border hover:border-sx-amber-border p-3.5 sm:p-4 transition-colors space-y-2"
                      >
                        <Link href="/wanted" className="block space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-sx-ink line-clamp-1">
                              {req.title}
                            </span>
                            <span className="font-mono font-bold text-sx-amber-text shrink-0">
                              Budget: {formatCurrency(req.budget_kes, "KES")}
                            </span>
                          </div>
                        </Link>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-sx-muted">
                          <span>
                            {getPlatformLabel(req.preferred_platform)} &middot;{" "}
                            {req.min_overall_rating}+ OVR
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            {match.count > 0 && (
                              <Link
                                href={match.browseHref}
                                className="font-bold text-sx-green-text hover:underline"
                              >
                                {match.count} live match{match.count === 1 ? "" : "es"} &rarr;
                              </Link>
                            )}
                            <Link
                              href="/wanted"
                              className="font-semibold text-sx-ink hover:text-sx-green-text"
                            >
                              Pitch Squad &rarr;
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-sx-subtle border border-sx-border p-4 flex items-center justify-between gap-3">
                  <p className="text-xs text-sx-muted">
                    Looking for a specific OVR or Epic card? Post what you want and let sellers match you.
                  </p>
                  <Link
                    href="/wanted?post=1"
                    className={getButtonClasses({
                      variant: "outline",
                      size: "sm",
                      className: "shrink-0",
                    })}
                  >
                    Post Request
                  </Link>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-sx-subtle border border-sx-border p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-sx-ink">
                <Bell className="w-4 h-4 text-sx-green-text shrink-0" />
                <span>
                  Tournaments are quiet right now — get alerted when the next cup opens
                </span>
              </div>
              <QuietAlertOptIn topic="tournament" compact />
            </div>

            <div className="md:border-l md:border-sx-border md:pl-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-sx-ink block">
                  Can&apos;t find the exact squad you want?
                </span>
                <span className="text-xs text-sx-muted block">
                  Post your target OVR, players, and KES budget for sellers to match.
                </span>
              </div>
              <Link
                href="/wanted?post=1"
                className={getButtonClasses({
                  variant: "outline",
                  size: "sm",
                  className: "shrink-0",
                })}
              >
                Request a Squad
              </Link>
            </div>
          </div>
        )}

        {/* Concise 3-Tile Interactive Utility Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
          {[
            {
              icon: ShieldAlert,
              title: "Trader Phone Check",
              desc: "Look up 07.../01... numbers for verified fraud reports before paying.",
              href: "/scammer-check",
            },
            {
              icon: Target,
              title: "Post Squad Request",
              desc: "Set your OVR, players, and KES budget so sellers come to you.",
              href: "/wanted?post=1",
            },
            {
              icon: Scale,
              title: "Compare Up to 4 Squads",
              desc: "See Cost per Epic/BT, Coins, OVR & Konami ID status side by side.",
              href: "/compare",
            },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <Link
                key={tool.title}
                href={tool.href}
                className="group p-3.5 sm:p-4 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="w-4 h-4 text-sx-green-text shrink-0" />
                    <ArrowRight className="w-3.5 h-3.5 text-sx-muted group-hover:text-sx-green-text transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <h3 className="text-xs sm:text-sm font-bold text-sx-ink font-display group-hover:text-sx-green-text transition-colors">
                    {tool.title}
                  </h3>
                  <p className="text-[11px] text-sx-muted leading-snug">
                    {tool.desc}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * Streamed async RSC: Editorial Guides & Platform Updates.
 */
async function GuidesSection() {
  let articles: NewsArticle[] = [];
  try {
    articles = await getCachedPublishedGuides();
  } catch {
    articles = [];
  }

  if (articles.length === 0) return null;

  return (
    <section className="py-8 sm:py-10 border-t border-sx-border">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-sx-green-text" />
              <span>eFootball 2027 Blog &amp; Meta Guides</span>
            </h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Plain-English guides: formations, meta squads and safe Konami ID handovers.
            </p>
          </div>
          <Link
            href="/news"
            className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-sx-green-text hover:underline shrink-0"
          >
            <span>All Guides</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {articles.map((article) => {
            const badge = getCategoryLabel(article.category);
            const readMin = Math.max(
              3,
              Math.ceil((article.content || "").split(/\s+/).length / 195)
            );
            return (
              <Link
                key={article.id}
                href={`/news/${article.slug}`}
                className="group flex flex-col justify-between rounded-xl border border-sx-border hover:border-sx-green-border bg-sx-subtle p-4 sm:p-5 transition-colors space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={`px-2 py-0.5 rounded border font-bold ${badge.color}`}>
                      {badge.label}
                    </span>
                    <span className="text-sx-muted flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {readMin} min
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-[15px] font-bold font-display text-sx-ink group-hover:text-sx-green-text transition-colors line-clamp-2 leading-snug">
                    {article.title}
                  </h3>
                  <p className="text-xs text-sx-muted line-clamp-2 leading-relaxed">
                    {article.summary}
                  </p>
                </div>

                <span className="text-xs font-semibold text-sx-green-text inline-flex items-center gap-1 pt-1">
                  <span>Read guide</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default async function HomePage() {
  let listings: Listing[] = [];
  let totalSquads = 0;
  let listingsLoadError = false;
  let platformMetrics: PlatformMetricsSnapshot | null = null;
  let recentActivity: PublicActivityEvent[] = [];

  const nowMs = Date.now();

  const [listingsOutcome, metricsOutcome, activityOutcome] = await Promise.allSettled([
    getCachedHomeListings(),
    getCachedPlatformMetrics(),
    getCachedRecentActivity(),
  ]);

  if (listingsOutcome.status === "fulfilled") {
    listings = listingsOutcome.value.listings || [];
    totalSquads = listingsOutcome.value.totalCount || listings.length;
  } else {
    listingsLoadError = true;
    console.error("HomePage listings query error:", listingsOutcome.reason);
  }

  if (metricsOutcome.status === "fulfilled") {
    platformMetrics = metricsOutcome.value;
  } else {
    console.error("HomePage platform metrics error:", metricsOutcome.reason);
  }

  if (activityOutcome.status === "fulfilled" && Array.isArray(activityOutcome.value)) {
    recentActivity = activityOutcome.value.map((ev) => ({
      ...ev,
      timeLabel: formatRelativePulseTime(ev.occurred_at, nowMs),
    }));
  }

  const spotlightSquads = selectSpotlightSquads(listings, 4);
  const heroStats = computeHomeHeroStats(listings, totalSquads);

  const homeJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": "https://www.efootballmarket.co.ke/#website",
        url: "https://www.efootballmarket.co.ke",
        name: "eFootballMarket",
        potentialAction: {
          "@type": "SearchAction",
          target: "https://www.efootballmarket.co.ke/browse?search={search_term_string}",
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Organization",
        "@id": "https://www.efootballmarket.co.ke/#organization",
        name: "eFootballMarket Kenya",
        url: "https://www.efootballmarket.co.ke",
        logo: "https://www.efootballmarket.co.ke/icon-512.png",
        contactPoint: {
          "@type": "ContactPoint",
          telephone: "+254-105-472-373",
          contactType: "customer support",
          areaServed: "KE",
          availableLanguage: ["en", "sw"],
        },
      },
    ],
  };

  return (
    <div className="min-h-screen bg-sx-canvas text-sx-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(homeJsonLd).replace(/</g, "\\u003c"),
        }}
      />

      {/* Newcomer quick-guide banner */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4">
        <GuideBanner
          id="home"
          text="Every eligible order is paid into escrow Till 1572931 — never straight to a seller — and buyers pay KES 0 checkout fees."
          href="/escrow-guarantee"
          linkLabel="How escrow works"
        />
      </div>

      {/* 1. STOCKX-STYLE HERO COMMAND DECK */}
      <section className="pt-3 pb-5 sm:pt-6 sm:pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-sx-subtle border border-sx-border shadow-raised grid grid-cols-1 lg:grid-cols-12 items-stretch overflow-hidden">
            <div className="lg:col-span-7 min-w-0 p-4 sm:p-7 lg:p-9 flex flex-col justify-between space-y-3.5 sm:space-y-4">
              <div className="space-y-2.5 sm:space-y-3.5">
                {heroStats.liveCount > 0 && (
                  <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1 rounded-full bg-sx-canvas border border-sx-border text-[11px] font-medium text-sx-muted">
                    <span className="w-2 h-2 rounded-full bg-sx-green" aria-hidden="true" />
                    <span className="font-bold text-sx-ink">
                      {heroStats.liveCount.toLocaleString("en-KE")} live squads
                    </span>
                    {heroStats.unlinkedCount > 0 && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span className="font-semibold text-sx-green-text">
                          {heroStats.unlinkedCount} unlinked IDs
                        </span>
                      </>
                    )}
                    {heroStats.floorPriceKes > 0 && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span className="font-mono">
                          From KES {heroStats.floorPriceKes.toLocaleString("en-KE")}
                        </span>
                      </>
                    )}
                    {heroStats.medianPriceKes > 0 && (
                      <>
                        <span className="hidden sm:inline" aria-hidden="true">&middot;</span>
                        <span className="hidden sm:inline font-mono">
                          Median KES {heroStats.medianPriceKes.toLocaleString("en-KE")}
                        </span>
                      </>
                    )}
                  </div>
                )}

                <h1 className="text-[26px] sm:text-[36px] lg:text-[42px] font-extrabold font-display tracking-[-0.035em] text-sx-ink leading-[1.08] sm:leading-[1.06] text-balance">
                  Find Your Next eFootball Squad in Kenya.
                </h1>

                {/* Predictive Multi-Token Squad & Phone Check Bar */}
                <SmartSearchBar variant="hero" />
                <p className="text-[11px] sm:text-xs text-sx-muted leading-relaxed">
                  Real seller accounts · KES 0 buyer fee · Till 1572931 holds your money until the 24h in-game check (eligible orders).
                </p>

                {/* High-Intent Shortcut Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible text-[11px] sm:text-xs pb-0.5 sm:pb-0">
                  <span className="text-sx-muted font-medium mr-0.5 shrink-0">Popular:</span>
                  {[
                    { label: "Unlinked ID", href: "/browse?konami=unlinked" },
                    { label: "Under KES 1,000", href: "/browse?maxPrice=1000" },
                    { label: "3200+ OVR", href: "/browse?minStrength=3200" },
                    { label: "Android", href: "/browse?platform=android" },
                    { label: "iOS", href: "/browse?platform=ios" },
                    { label: "Scammer Check", href: "/scammer-check" },
                  ].map((pill) => (
                    <Link
                      key={pill.label}
                      href={pill.href}
                      className="min-h-[32px] shrink-0 whitespace-nowrap inline-flex items-center px-3 py-1 rounded-full bg-sx-stone/80 hover:bg-sx-elevated border border-sx-border-strong/70 hover:border-sx-green-text text-sx-ink font-semibold transition-colors"
                    >
                      {pill.label}
                    </Link>
                  ))}
                </div>

                {/* Compact Interactive Spotlight Strip on Mobile */}
                <HeroSpotlightDeck squads={spotlightSquads} variant="mobile" />
              </div>

              {/* Primary CTAs + Concise Escrow Strip */}
              <div className="space-y-2.5 pt-0.5">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3">
                  <Link
                    href="/browse"
                    className={getButtonClasses({
                      variant: "primary",
                      size: "lg",
                      className:
                        "w-full sm:w-auto min-h-[44px] sm:min-h-[46px] px-3 sm:px-6 text-xs sm:text-sm whitespace-nowrap",
                    })}
                  >
                    <span>Browse Squads{totalSquads > 0 ? ` (${totalSquads})` : ""}</span>
                    <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  </Link>
                  <Link
                    href="/seller/create-listing"
                    className={getButtonClasses({
                      variant: "outline",
                      size: "lg",
                      className:
                        "w-full sm:w-auto min-h-[44px] sm:min-h-[46px] px-3 sm:px-6 text-xs sm:text-sm whitespace-nowrap",
                    })}
                  >
                    <span>Sell Your Squad</span>
                  </Link>
                </div>

                <div className="px-3 py-2 rounded-xl bg-sx-canvas border border-sx-border flex flex-wrap items-center justify-between gap-2 text-xs text-sx-ink-soft">
                  <span className="inline-flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
                    <span>
                      <strong className="text-sx-ink">Till 1572931 Checkout Hold</strong> · KES 0 Buyer Fee · 24h Login Check
                    </span>
                  </span>
                  <DetailTabLink href="/escrow-guarantee">
                    Escrow Info
                  </DetailTabLink>
                </div>
              </div>
            </div>

            {/* Interactive Desktop Squad Spotlight Deck */}
            <div className="hidden lg:block lg:col-span-5">
              <HeroSpotlightDeck squads={spotlightSquads} variant="desktop" />
            </div>
          </div>
        </div>
      </section>

      {/* 2. AVAILABLE SQUADS GRID (Live Tiers, Hot Players & Instant Sort) */}
      <section className="py-7 sm:py-9 border-t border-sx-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-sx-ink font-display tracking-tight">
                Available Squads
              </h2>
              <p className="text-xs text-sx-muted mt-0.5">
                Compare OVR · Epics · Coins · Price — KES 0 buyer fee
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <Link
                href="/browse?matchmaker=1"
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-sx-ink hover:text-sx-green-text hover:underline"
              >
                <span>3-Tap Matchmaker</span>
              </Link>
              <Link
                href="/browse"
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-sx-green-text hover:underline"
              >
                <span>Full Catalogue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {listings.length > 0 ? (
            <HomeSquadCatalog
              listings={listings}
              totalSquads={totalSquads}
              nowMs={nowMs}
            />
          ) : listingsLoadError ? (
            <div className="rounded-xl bg-sx-subtle border border-sx-border p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div className="space-y-1.5 max-w-lg">
                <h3 className="text-base font-bold text-sx-ink font-display">
                  Could not load open squads right now
                </h3>
                <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
                  We had a temporary connection hiccup fetching live squads. Please refresh or open the full browse catalogue.
                </p>
              </div>
              <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <Link
                  href="/browse"
                  className={getButtonClasses({
                    variant: "primary",
                    size: "md",
                    className: "w-full sm:w-auto h-10",
                  })}
                >
                  Browse Catalogue
                </Link>
                <Link
                  href="/seller/create-listing"
                  className={getButtonClasses({
                    variant: "outline",
                    size: "md",
                    className: "w-full sm:w-auto h-10",
                  })}
                >
                  Sell Your Squad
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-sx-subtle border border-sx-border p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div className="space-y-1.5 max-w-lg">
                <h3 className="text-base font-bold text-sx-ink font-display">
                  No open squads listed right now
                </h3>
                <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
                  We only show real seller accounts — never fake placeholder stock. Get alerted when the next squad is listed, or list your own Clean Konami ID squad for free.
                </p>
              </div>
              <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <QuietAlertOptIn topic="new_squads" compact />
                <Link
                  href="/seller/create-listing"
                  className={getButtonClasses({
                    variant: "outline",
                    size: "md",
                    className: "w-full sm:w-auto h-10",
                  })}
                >
                  Sell Your Squad
                </Link>
              </div>
            </div>
          )}

          <WhatsAppChannelBanner variant="compact" />
        </div>
      </section>

      {/* 3. RECENTLY INSPECTED SQUADS (Returning visitors only) */}
      <RecentlyViewedRow title="Continue Inspecting" minItems={1} />

      {/* 4. LIVE LEDGER, KPI SNAPSHOT & INTERACTIVE ESCROW SIMULATOR */}
      <section className="py-8 sm:py-9 border-t border-sx-border bg-sx-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
                How Buying &amp; Selling Works
              </h2>
              <p className="text-xs text-sx-muted mt-0.5">
                You pay into Till 1572931 → you inspect the squad in-game for 24h → only then is the seller paid. Try the simulator.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <DetailTabLink href="/escrow-guarantee" variant="pill">
                Full Rules &amp; Fee Table
              </DetailTabLink>
              <DetailTabLink href="/dispute-policy" variant="pill">
                Refund &amp; Dispute Rules
              </DetailTabLink>
            </div>
          </div>

          {platformMetrics && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  label: "Published squads",
                  value: platformMetrics.published_listings,
                },
                {
                  label: "Unlinked clean IDs",
                  value: heroStats.unlinkedCount,
                },
                {
                  label: "Completed escrow trades",
                  value: platformMetrics.completed_trades,
                },
                {
                  label: "Registered traders",
                  value: platformMetrics.registered_traders,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-4 rounded-xl bg-sx-canvas border border-sx-border shadow-panel transition-colors hover:border-sx-green-border"
                >
                  <div className="text-[28px] sm:text-[32px] font-extrabold text-sx-ink font-display tabular-nums leading-none tracking-tight">
                    {stat.value.toLocaleString("en-KE")}
                  </div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.09em] text-sx-muted mt-2">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          <LiveActivityPulse events={recentActivity} />

          {/* Progressive disclosure: simulator stays one tap away, homepage stays light */}
          <details className="group rounded-2xl border border-sx-border bg-sx-canvas">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2 text-xs font-semibold text-sx-ink">
                <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" aria-hidden="true" />
                <span>Try the 30-second escrow walkthrough</span>
              </span>
              <ChevronDown
                className="w-4 h-4 text-sx-muted transition-transform duration-200 group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-sx-border p-3 sm:p-4">
              <EscrowInteractivePreview />
            </div>
          </details>
        </div>
      </section>

      {/* 5. STREAMED CUPS, BUYER REQUESTS & QUICK TOOLS */}
      <Suspense
        fallback={
          <section className="py-8 sm:py-10 border-t border-sx-border">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="h-24 rounded-xl bg-sx-subtle border border-sx-border animate-pulse" />
            </div>
          </section>
        }
      >
        <CommunityActivitySection />
      </Suspense>

      {/* 6. STREAMED GUIDES & PLATFORM UPDATES */}
      <Suspense
        fallback={
          <section className="py-8 sm:py-10 border-t border-sx-border">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-3 gap-5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-xl bg-sx-subtle border border-sx-border animate-pulse"
                />
              ))}
            </div>
          </section>
        }
      >
        <GuidesSection />
      </Suspense>

      {/* 7. CONCISE SUPPORT DESK & NON-AFFILIATION BAR */}
      <section className="py-7 sm:py-8 border-t border-sx-border bg-sx-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="rounded-2xl bg-sx-canvas border border-sx-border p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="flex items-center gap-2 text-xs font-bold text-sx-green-text uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                <span>Nairobi Concierge &amp; Handover Help</span>
              </div>
              <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
                Need help with a Link or a Konami ID rebind? WhatsApp our desk{" "}
                <a
                  href="https://wa.me/254105472373"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-sx-ink underline hover:text-sx-green-text inline-flex items-center gap-1 align-baseline"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5 inline" />
                  <span>WhatsApp</span>
                </a>{" "}
                (8 AM – 10 PM EAT).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <DetailTabLink
                href="/news/how-to-verify-clean-konami-id-before-releasing-escrow"
                variant="pill"
              >
                Clean Konami ID Guide
              </DetailTabLink>
              <DetailTabLink href="/seller/guidelines" variant="pill">
                Seller Payout Rules
              </DetailTabLink>
              <DetailTabLink href="/contact" variant="pill">
                Concierge Help
              </DetailTabLink>
            </div>
          </div>

          <p className="text-[11px] text-sx-muted">
            eFootballMarket is an independent Kenyan marketplace and is not affiliated with,
            endorsed by, or sponsored by KONAMI. Squad descriptions are seller-provided and
            not pre-audited. Funds paid at checkout are held by eFootballMarket until delivery
            is confirmed.
          </p>
        </div>
      </section>
    </div>
  );
}
