"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Listing } from "@/types/database";
import { VerifiedSellerBadge } from "@/components/marketplace/VerifiedSellerBadge";
import { FavoriteButton } from "@/components/marketplace/FavoriteButton";
import { CompareButton } from "@/components/marketplace/CompareButton";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getShortPlatformLabel,
  getShortPlaystyleLabel,
} from "@/lib/utils";
import {
  ArrowRight,
  Coins,
  Eye,
  Flame,
  Images,
  Lock,
  Repeat2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";

export interface ListingCardProps {
  listing: Listing;
  featured?: boolean;
  priority?: boolean;
  initialFavorited?: boolean;
  favoriteStatusLoading?: boolean;
  onQuickInspect?: (listing: Listing) => void;
  nowMs?: number;
  duplicateCount?: number;
}

function SquadPlaceholder({ ovr }: { ovr?: number }) {
  return (
    <div className="w-full h-full bg-sx-stone relative flex items-center justify-center p-4 overflow-hidden">
      <svg
        viewBox="0 0 320 200"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full text-sx-green-text/75"
        aria-hidden="true"
      >
        <rect
          x="22"
          y="16"
          width="276"
          height="168"
          rx="8"
          fill="currentColor"
          fillOpacity="0.06"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1.5"
        />
        <line
          x1="160"
          y1="16"
          x2="160"
          y2="184"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />
        <circle
          cx="160"
          cy="100"
          r="24"
          stroke="currentColor"
          strokeOpacity="0.24"
          strokeWidth="1.5"
        />
      </svg>
      {ovr ? (
        <span className="absolute bottom-3 left-3.5 text-[11px] font-mono font-bold text-sx-muted">
          {ovr} OVR
        </span>
      ) : null}
    </div>
  );
}

export function ListingCard({
  listing,
  priority = false,
  initialFavorited,
  favoriteStatusLoading = false,
  onQuickInspect,
  nowMs,
  duplicateCount = 0,
}: ListingCardProps) {
  const galleryImages = useMemo(() => {
    const raw = Array.isArray(listing.images) ? [...listing.images] : [];
    return raw
      .filter((img) => Boolean(img?.image_url))
      .sort((a, b) => {
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return (a.display_order || 0) - (b.display_order || 0);
      });
  }, [listing.images]);

  const [imgIdx, setImgIdx] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const candidateImage = galleryImages[imgIdx]?.image_url || galleryImages[0]?.image_url;
  const activeImage = candidateImage && !failedImages[candidateImage] ? candidateImage : undefined;

  const isAvailable = listing.status === "published";
  const previousPrice = Number(listing.previous_price || 0);
  const priceDropPercent =
    isAvailable && previousPrice > Number(listing.price) && Number(listing.price) > 0
      ? Math.round(((previousPrice - Number(listing.price)) / previousPrice) * 100)
      : 0;

  const epics =
    (listing.epic_players_count || 0) + (listing.big_time_players_count || 0);
  const specialCards =
    (listing.legend_players_count || 0) + (listing.highlight_players_count || 0);
  const coins = listing.coin_balance || 0;
  const gp = listing.gp_balance || 0;
  const division = listing.current_division || 0;
  const playstyle = getShortPlaystyleLabel(listing.primary_playstyle);
  const displayTitle = formatSmartListingTitle(listing);
  const keyPlayers = (listing.key_players_list || []).filter(Boolean).slice(0, 3);
  const kesPerEpic =
    epics >= 8 && Number(listing.price || 0) > 0
      ? Math.round(Number(listing.price) / epics)
      : null;
  const isRecentDrop = Boolean(
    nowMs &&
      listing.created_at &&
      nowMs - Date.parse(listing.created_at) <= 72 * 3600 * 1000
  );
  const isUnlinkedId = listing.konami_id_status === "unlinked";
  const viewsCount = Number(listing.views_count || 0);
  const isHighDemand = viewsCount >= 180;

  const canOptimize =
    Boolean(activeImage) &&
    (activeImage!.startsWith("/") ||
      activeImage!.includes(".supabase.co") ||
      activeImage!.includes("images.unsplash.com"));

  const handleImagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || galleryImages.length <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    const nextIdx = Math.floor(relX * galleryImages.length);
    if (nextIdx !== imgIdx) {
      setImgIdx(nextIdx);
    }
  };

  return (
    <article className="group sx-card-lift relative w-full h-full flex flex-col rounded-2xl bg-sx-subtle border border-sx-border hover:border-sx-green-border shadow-raised hover:shadow-floating">
      {/* 1. Squad Screenshot + Multi-Photo Hover Scrubber */}
      <div
        onPointerMove={handleImagePointerMove}
        onMouseLeave={() => setImgIdx(0)}
        className="block relative aspect-[4/3] w-full bg-sx-stone overflow-hidden rounded-t-2xl border-b border-sx-border"
      >
        <Link
          href={`/listings/${listing.id}`}
          aria-label={`Inspect ${displayTitle}`}
          className="absolute inset-0 z-0 block"
        >
          {activeImage ? (
            <Image
              src={activeImage}
              alt=""
              fill
              priority={priority}
              loading={priority ? "eager" : "lazy"}
              sizes="(max-width: 640px) 94vw, (max-width: 1024px) 46vw, 300px"
              unoptimized={!canOptimize}
              onError={() => {
                setFailedImages((prev) => ({ ...prev, [activeImage]: true }));
              }}
              className="object-cover object-top transition-transform duration-500 ease-premium group-hover:scale-[1.03]"
            />
          ) : (
            <SquadPlaceholder ovr={listing.overall_team_strength} />
          )}
        </Link>

        {/* Top progress segments; the visible photo-count button below cycles images. */}
        {galleryImages.length > 1 && isAvailable && (
          <>
            <div className="absolute top-1.5 left-2.5 right-2.5 flex items-center gap-1 z-20 pointer-events-none opacity-80">
              {galleryImages.map((img, i) => (
                <span
                  key={img.id || i}
                  className={`h-0.5 flex-1 rounded-full transition-colors ${
                    i === imgIdx ? "bg-emerald-400" : "bg-white/35"
                  }`}
                />
              ))}
            </div>
          </>
        )}

        {!isAvailable && (
          <div className="absolute inset-0 bg-sx-canvas/90 z-30 flex items-center justify-center p-3">
            <span className="px-3.5 py-1.5 rounded-full bg-sx-contrast text-sx-contrast-fg font-bold text-xs flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{listing.status === "sold" ? "Sold" : "In Escrow"}</span>
            </span>
          </div>
        )}

        {/* Top Bar: Platform & OVR */}
        <div
          className={`absolute ${
            galleryImages.length > 1 ? "top-3.5" : "top-2.5"
          } left-2.5 right-2.5 flex items-center justify-between gap-1.5 pointer-events-none z-20`}
        >
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10.5px] font-bold text-white uppercase tracking-wide">
              {getShortPlatformLabel(listing.platform)}
            </span>
            {isRecentDrop && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-600/95 text-[10px] font-bold text-white uppercase tracking-wide">
                New
              </span>
            )}
            {listing.allows_swap && (
              <span
                title={
                  listing.swap_preferences ||
                  "Seller is open to clean Konami ID squad swaps + KES top-up"
                }
                className="px-2 py-0.5 rounded-md bg-indigo-600/90 text-[10px] font-bold text-white inline-flex items-center gap-1"
              >
                <Repeat2 className="w-2.5 h-2.5" />
                <span>Swap</span>
              </span>
            )}
            {duplicateCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-semibold text-white">
                +{duplicateCount} copy
              </span>
            )}
          </div>

          <span className="px-2.5 py-0.5 rounded-md bg-black/80 border border-emerald-400/40 text-[11px] font-mono font-extrabold text-emerald-300">
            {listing.overall_team_strength} OVR
          </span>
        </div>

        {/* Bottom Overlay: Optional Division / Photo Count + Compare & Save */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 z-20 pointer-events-none">
          <div className="flex items-center gap-1.5">
            {division >= 1 && division <= 3 ? (
              <span className="px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-bold text-amber-300 inline-flex items-center gap-1">
                <Trophy className="w-2.5 h-2.5" />
                <span>Div {division}</span>
              </span>
            ) : null}

            {galleryImages.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setImgIdx((prev) => (prev + 1) % galleryImages.length);
                }}
                aria-label={`Next squad screenshot (${imgIdx + 1} of ${galleryImages.length})`}
                title="Tap to cycle squad screenshots"
                className="pointer-events-auto h-7 px-2 rounded-md bg-black/80 border border-white/15 text-[10px] font-mono font-bold text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Images className="w-2.5 h-2.5 text-emerald-300" />
                <span>
                  {imgIdx + 1}/{galleryImages.length}
                </span>
              </button>
            )}
          </div>

          {isAvailable && (
            <div className="pointer-events-auto flex items-center gap-1.5">
              <CompareButton listing={listing} variant="icon" />
              <FavoriteButton
                listingId={listing.id}
                initialFavorited={initialFavorited}
                initialCount={listing.favorites_count || 0}
                statusLoading={favoriteStatusLoading}
                variant="icon"
              />
            </div>
          )}
        </div>
      </div>

      {/* 2. Key Comparable Details + One Clear Price */}
      <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <Link href={`/listings/${listing.id}`} className="block">
            <h3 className="text-sm sm:text-[15px] font-bold text-sx-ink line-clamp-2 leading-snug group-hover:text-sx-green-text transition-colors font-display">
              {displayTitle}
            </h3>
          </Link>

          {/* Comparable Spec Pills: Epics, Coins, Playstyle */}
          <div className="flex flex-wrap items-center gap-1.5">
            {epics > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[11px] font-semibold">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>
                  {epics} {epics === 1 ? "Epic" : "Epics"}
                </span>
              </span>
            ) : specialCards > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-border text-sx-ink-soft text-[11px] font-semibold">
                <Sparkles className="w-3 h-3 text-sx-green-text shrink-0" />
                <span>{specialCards} Cards</span>
              </span>
            ) : null}

            {coins > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[11px] font-mono font-bold">
                <Coins className="w-3 h-3 shrink-0" />
                <span>{formatCompactNumber(coins)} Coins</span>
              </span>
            )}

            {playstyle && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-border text-sx-muted text-[11px] font-medium">
                <Zap className="w-2.5 h-2.5 text-sx-green-text shrink-0" />
                <span>{playstyle}</span>
              </span>
            )}

            {epics === 0 && coins === 0 && gp > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-border text-sx-muted text-[11px] font-mono font-semibold">
                {formatCompactNumber(gp)} GP
              </span>
            )}

            {isUnlinkedId && (
              <span
                title="Seller reports Konami ID is not yet linked so you can bind your own email."
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-green-border text-sx-green-text text-[10.5px] font-semibold"
              >
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                <span>Unlinked ID</span>
              </span>
            )}

            {kesPerEpic !== null && (
              <span
                title={`Asking price divided by ${epics} Epic/Big Time cards`}
                className="inline-flex items-center px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-border text-sx-muted text-[10.5px] font-mono font-semibold"
              >
                ~KES {kesPerEpic.toLocaleString("en-KE")}/Epic
              </span>
            )}

            {listing.screenshot_verified && (
              <span
                title="Screenshot passed unique perceptual-fingerprint screening against stolen or recycled squad photos."
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-canvas border border-sx-green-border text-sx-green-text text-[10.5px] font-semibold"
              >
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                <span>Original Photos</span>
              </span>
            )}
            {isHighDemand && (
              <span
                title={`${viewsCount.toLocaleString("en-KE")} buyer views recorded on this squad`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[10.5px] font-semibold"
              >
                <Flame className="w-2.5 h-2.5 shrink-0" />
                <span>Hot &middot; {formatCompactNumber(viewsCount)} views</span>
              </span>
            )}
          </div>

          {/* Notable Players */}
          {keyPlayers.length > 0 && (
            <p className="text-[11.5px] text-sx-muted truncate">
              <span className="font-semibold text-sx-ink-soft">Players:</span>{" "}
              {keyPlayers.join(", ")}
            </p>
          )}
        </div>

        {/* One Clear Price + Single Clear Seller Badge */}
        <div className="space-y-2.5 pt-2.5 border-t border-sx-border">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
              <span className="text-lg sm:text-[19px] font-extrabold text-sx-ink font-display tracking-tight leading-none font-mono">
                {formatCurrency(listing.price, listing.currency)}
              </span>
              {priceDropPercent >= 5 && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sx-green text-white text-[10px] font-bold">
                  -{priceDropPercent}% Drop
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onQuickInspect && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onQuickInspect(listing);
                  }}
                  aria-label={`Quick peek ${displayTitle}`}
                  title="Quick peek gallery & full player list"
                  className="inline-flex items-center justify-center min-h-[34px] w-[34px] rounded-lg bg-sx-canvas hover:bg-sx-stone border border-sx-border-strong/70 text-sx-ink transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              )}
              <Link
                href={`/listings/${listing.id}`}
                className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg bg-sx-canvas hover:bg-sx-green hover:text-white border border-sx-border-strong/70 hover:border-sx-green text-xs font-bold text-sx-ink transition-colors shrink-0"
              >
                <span>Inspect</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="pt-2 border-t border-sx-border/60 flex items-center justify-between gap-1.5">
            <VerifiedSellerBadge
              seller={listing.seller}
              size="sm"
              showPopover={true}
            />

            <span
              title="Your M-Pesa payment stays on Till 1572931 while you log in and check the squad for 24 hours."
              className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sx-muted"
            >
              <Lock className="w-3 h-3 text-sx-green-text shrink-0" />
              <span>24h Escrow</span>
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
