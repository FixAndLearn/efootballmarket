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
  Eye,
  Repeat2,
  ShieldCheck,
  Sparkles,
  Zap,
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

function formatCompactKes(price: number): string {
  const n = Math.round(Number(price || 0));
  if (n >= 1000) {
    const k = n / 1000;
    return `KES ${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `KES ${n.toLocaleString("en-KE")}`;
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
  const views = Number(active.views_count || 0);
  const isUnlinked = active.konami_id_status === "unlinked";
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
          <div className="flex items-center gap-2 text-[11px]">
            <span className="font-mono font-extrabold text-sx-ink">
              {formatCurrency(active.price, active.currency)}
            </span>
            {isUnlinked && (
              <span className="text-[10px] font-semibold text-sx-green-text">
                Unlinked ID
              </span>
            )}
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
    <div className="relative min-h-[410px] h-full bg-sx-stone border-l border-sx-border flex flex-col justify-between overflow-hidden">
      {/* Live Squad Screenshot Frame */}
      <figure className="relative flex-1 min-h-[245px] bg-sx-elevated overflow-hidden">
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
        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-black/40 pointer-events-none" />

        {/* Top Bar: Live Demand & Deck Counter */}
        <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/80 backdrop-blur-sm border border-white/15 text-[10.5px] font-mono font-bold text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>FEATURED DROP</span>
              <span className="text-white/60" aria-hidden="true">&middot;</span>
              <span className="text-emerald-300">
                {index + 1}/{safeSquads.length}
              </span>
            </div>

            {views >= 10 && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/75 border border-white/15 text-[10px] font-mono font-semibold text-white/90">
                <Eye className="w-3 h-3 text-emerald-300" />
                <span>{views}</span>
              </span>
            )}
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

        {/* Bottom-left quick badges above panel */}
        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10.5px] font-bold text-white uppercase">
              {getShortPlatformLabel(active.platform)}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-black/80 border border-emerald-400/50 text-[10.5px] font-mono font-extrabold text-emerald-300">
              {active.overall_team_strength} OVR
            </span>
            {isUnlinked && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-600/95 text-[10px] font-bold text-white inline-flex items-center gap-1">
                <ShieldCheck className="w-2.5 h-2.5" />
                <span>Unlinked ID</span>
              </span>
            )}
            {active.allows_swap && (
              <span className="px-2 py-0.5 rounded-md bg-amber-700/95 text-[10px] font-bold text-white inline-flex items-center gap-1">
                <Repeat2 className="w-2.5 h-2.5" />
                <span>Swap Paused</span>
              </span>
            )}
          </div>
        </div>
      </figure>

      {/* Solid Theme-Adaptive Telemetry Panel */}
      <div className="p-4 bg-sx-canvas border-t border-sx-border space-y-3">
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

        {/* Action Strip */}
        <div className="pt-2 border-t border-sx-border/70 flex items-center justify-between gap-2">
          <CompareButton listing={active} variant="pill" />
          <div className="flex items-center gap-1.5">
            <Link
              href={`/pay/${active.id}`}
              className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg bg-sx-subtle hover:bg-sx-stone border border-sx-border text-xs font-bold text-sx-ink transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Buy Now</span>
            </Link>
            <Link
              href={`/listings/${active.id}`}
              className="inline-flex items-center gap-1 min-h-[34px] px-3.5 py-1.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-xs font-bold text-white transition-colors"
            >
              <span>Inspect</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Curated 4-Squad Queue Switcher */}
        {safeSquads.length > 1 && (
          <div
            role="group"
            aria-label="Switch spotlight squad"
            className="grid grid-cols-4 gap-1.5 pt-1"
          >
            {safeSquads.map((item, i) => {
              const selected = i === index;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveIndex(i)}
                  aria-pressed={selected}
                  aria-label={`Spotlight ${i + 1}: ${item.overall_team_strength} OVR, ${formatCurrency(item.price, item.currency)}`}
                  className={`text-left px-2 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? "bg-sx-green-tint border-sx-green-border"
                      : "bg-sx-subtle hover:bg-sx-stone border-sx-border"
                  }`}
                >
                  <span
                    className={`block text-[10px] font-mono font-extrabold leading-tight ${
                      selected ? "text-sx-green-text" : "text-sx-ink"
                    }`}
                  >
                    {item.overall_team_strength} OVR
                  </span>
                  <span className="block text-[10px] font-mono text-sx-muted truncate">
                    {formatCompactKes(item.price)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
