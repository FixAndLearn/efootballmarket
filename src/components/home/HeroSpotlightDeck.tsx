"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Listing } from "@/types/database";
import { CompareButton } from "@/components/marketplace/CompareButton";
import { getSellerTier } from "@/lib/utils/sellerTier";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getShortPlatformLabel,
} from "@/lib/utils";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  Repeat2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

interface HeroSpotlightDeckProps {
  squads: Listing[];
  variant?: "desktop" | "mobile";
}

function getOrderedImages(listing: Listing): string[] {
  const imgs = Array.isArray(listing.images) ? [...listing.images] : [];
  imgs.sort((a, b) => {
    if (a.is_primary && !b.is_primary) return -1;
    if (!a.is_primary && b.is_primary) return 1;
    return (a.display_order || 0) - (b.display_order || 0);
  });
  return imgs.map((i) => i.image_url).filter(Boolean);
}

export function HeroSpotlightDeck({
  squads,
  variant = "desktop",
}: HeroSpotlightDeckProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const safeSquads = useMemo(
    () => (Array.isArray(squads) ? squads.filter(Boolean) : []),
    [squads]
  );

  if (safeSquads.length === 0) {
    if (variant === "mobile") return null;
    return (
      <div className="relative min-h-[380px] h-full bg-sx-elevated border-l border-sx-border overflow-hidden">
        <Image
          src="/images/sx-hero-banner.jpg"
          alt="eFootball Mobile and PlayStation squads in Kenya"
          fill
          priority
          sizes="42vw"
          className="object-cover object-center"
        />
      </div>
    );
  }

  const index = activeIndex % safeSquads.length;
  const active = safeSquads[index];
  const candidateUrls = getOrderedImages(active);
  const primaryImage =
    candidateUrls.find((url) => !failedUrls[url]) || "/images/sx-hero-banner.jpg";

  const canOptimize =
    primaryImage.startsWith("/") ||
    primaryImage.includes(".supabase.co") ||
    primaryImage.includes("images.unsplash.com");

  const epics =
    (active.epic_players_count || 0) + (active.big_time_players_count || 0);
  const coins = active.coin_balance || 0;
  const title = formatSmartListingTitle(active);
  const tier = getSellerTier(
    active.seller?.completed_sales_count || 0,
    active.seller?.seller_rating || 0,
    Boolean(active.seller?.is_verified_seller),
    active.seller?.confirmed_recall_count || 0,
    active.seller?.seller_tier
  );

  const cycleNext = () =>
    setActiveIndex((prev) => (prev + 1) % safeSquads.length);
  const cyclePrev = () =>
    setActiveIndex((prev) => (prev - 1 + safeSquads.length) % safeSquads.length);

  if (variant === "mobile") {
    return (
      <div className="lg:hidden rounded-xl bg-sx-canvas border border-sx-border p-2.5 flex items-center gap-2.5">
        <Link
          href={`/listings/${active.id}`}
          className="relative w-16 h-12 rounded-lg overflow-hidden bg-sx-stone border border-sx-border shrink-0"
        >
          <Image
            src={primaryImage}
            alt={title}
            fill
            sizes="64px"
            unoptimized={!canOptimize}
            onError={() =>
              setFailedUrls((prev) => ({ ...prev, [primaryImage]: true }))
            }
            className="object-cover object-top"
          />
        </Link>

        <Link href={`/listings/${active.id}`} className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-sx-green-text">
            <span>SPOTLIGHT</span>
            <span aria-hidden="true">&middot;</span>
            <span>{active.overall_team_strength} OVR</span>
            {epics > 0 && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>{epics} Epics</span>
              </>
            )}
          </div>
          <div className="text-xs font-bold text-sx-ink truncate font-display">
            {title}
          </div>
          <div className="text-[11px] font-mono font-extrabold text-sx-ink">
            {formatCurrency(active.price, active.currency)}
          </div>
        </Link>

        {safeSquads.length > 1 && (
          <button
            type="button"
            onClick={cycleNext}
            aria-label={`Next spotlight squad (${index + 1} of ${safeSquads.length})`}
            className="min-h-[36px] px-2.5 rounded-lg bg-sx-subtle hover:bg-sx-stone border border-sx-border text-[11px] font-mono font-bold text-sx-ink inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <span>
              {index + 1}/{safeSquads.length}
            </span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative min-h-[390px] h-full bg-sx-stone border-l border-sx-border flex flex-col justify-between overflow-hidden">
      {/* Live Squad Screenshot Frame */}
      <figure className="relative flex-1 min-h-[250px] bg-sx-elevated overflow-hidden">
        <Link
          href={`/listings/${active.id}`}
          aria-label={`Inspect featured squad: ${title}`}
          className="block absolute inset-0"
        >
          <Image
            key={primaryImage}
            src={primaryImage}
            alt={title}
            fill
            priority={index === 0}
            sizes="42vw"
            unoptimized={!canOptimize}
            onError={() =>
              setFailedUrls((prev) => ({ ...prev, [primaryImage]: true }))
            }
            className="object-cover object-top transition-transform duration-500 hover:scale-[1.02]"
          />
        </Link>
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-black/35 pointer-events-none" />

        {/* Top Bar: Deck Counter & Next/Prev Controls */}
        <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/80 backdrop-blur-sm border border-white/15 text-[10.5px] font-mono font-bold text-white">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            <span>LIVE SPOTLIGHT</span>
            <span className="text-white/60" aria-hidden="true">&middot;</span>
            <span className="text-emerald-300">
              {index + 1}/{safeSquads.length}
            </span>
          </div>

          {safeSquads.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={cyclePrev}
                aria-label="Previous featured squad"
                className="w-8 h-8 rounded-full bg-black/80 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={cycleNext}
                aria-label="Next featured squad"
                className="w-8 h-8 rounded-full bg-black/80 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Bottom-left quick badges above card */}
        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10.5px] font-bold text-white uppercase">
              {getShortPlatformLabel(active.platform)}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-black/80 border border-emerald-400/50 text-[10.5px] font-mono font-extrabold text-emerald-300">
              {active.overall_team_strength} OVR
            </span>
            {active.allows_swap && (
              <span className="px-2 py-0.5 rounded-md bg-indigo-600/90 text-[10.5px] font-bold text-white inline-flex items-center gap-1">
                <Repeat2 className="w-2.5 h-2.5" />
                <span>Swap</span>
              </span>
            )}
          </div>

          {safeSquads.length > 1 && (
            <div className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full bg-black/75 border border-white/15">
              {safeSquads.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveIndex(i)}
                  aria-label={`Show featured squad ${i + 1} of ${safeSquads.length}`}
                  aria-current={i === index ? "true" : undefined}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    i === index
                      ? "w-4 bg-emerald-400"
                      : "w-1.5 bg-white/45 hover:bg-white/75"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </figure>

      {/* Solid Theme-Adaptive Telemetry Panel (High Contrast in Light & Dark) */}
      <div className="p-4 bg-sx-canvas border-t border-sx-border space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/listings/${active.id}`}
              className="group inline-block max-w-full"
            >
              <h2 className="text-sm font-bold text-sx-ink font-display truncate group-hover:text-sx-green-text transition-colors">
                {title}
              </h2>
            </Link>
            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
              {epics > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-green-tint border border-sx-green-border text-sx-green-text font-semibold">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>{epics} Epics</span>
                </span>
              )}
              {coins > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text font-mono font-bold">
                  <Coins className="w-3 h-3 shrink-0" />
                  <span>{formatCompactNumber(coins)} Coins</span>
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold ${tier.badgeClass}`}
              >
                <ShieldCheck className="w-3 h-3 shrink-0" />
                <span>{tier.shortLabel}</span>
              </span>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="block text-base font-extrabold font-mono text-sx-ink leading-none">
              {formatCurrency(active.price, active.currency)}
            </span>
            <span className="block text-[10px] text-sx-muted mt-1">
              KES 0 Buyer Fee
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-sx-border/70 flex items-center justify-between gap-2">
          <CompareButton listing={active} variant="pill" />
          <Link
            href={`/listings/${active.id}`}
            className="inline-flex items-center gap-1 min-h-[34px] px-3.5 py-1.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-xs font-bold text-white transition-colors"
          >
            <span>Inspect Squad</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
