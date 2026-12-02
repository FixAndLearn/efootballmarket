"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Listing } from "@/types/database";
import { VerifiedSellerBadge } from "@/components/marketplace/VerifiedSellerBadge";
import { FavoriteButton } from "@/components/marketplace/FavoriteButton";
import { CompareButton } from "@/components/marketplace/CompareButton";
import { getButtonClasses } from "@/components/ui/Button";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getKonamiIdStatusInfo,
  getPlatformLabel,
  getPlaystyleLabel,
} from "@/lib/utils";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  ExternalLink,
  Eye,
  Lock,
  Repeat2,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";

interface QuickInspectDrawerProps {
  listing: Listing | null;
  allListings: Listing[];
  onSelectListing: (listing: Listing) => void;
  onClose: () => void;
  initialFavorited?: boolean;
  favoriteStatusLoading?: boolean;
}

export function QuickInspectDrawer({
  listing,
  allListings,
  onSelectListing,
  onClose,
  initialFavorited,
  favoriteStatusLoading = false,
}: QuickInspectDrawerProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [imgIdx, setImgIdx] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setImgIdx(0);
    setFailedImages({});
  }, [listing?.id]);

  const currentIndex = useMemo(() => {
    if (!listing) return -1;
    return allListings.findIndex((item) => item.id === listing.id);
  }, [allListings, listing]);

  const prevListing = currentIndex > 0 ? allListings[currentIndex - 1] : null;
  const nextListing =
    currentIndex >= 0 && currentIndex < allListings.length - 1
      ? allListings[currentIndex + 1]
      : null;

  useEffect(() => {
    if (!listing) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowLeft" && prevListing) {
        event.preventDefault();
        onSelectListing(prevListing);
      } else if (event.key === "ArrowRight" && nextListing) {
        event.preventDefault();
        onSelectListing(nextListing);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [listing, prevListing, nextListing, onSelectListing, onClose]);

  const images = useMemo(() => {
    if (!listing || !Array.isArray(listing.images)) return [];
    return [...listing.images]
      .filter((img) => Boolean(img?.image_url))
      .sort((a, b) => {
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return (a.display_order || 0) - (b.display_order || 0);
      });
  }, [listing]);

  if (!listing) return null;

  const activeImageObj = images[imgIdx] || images[0];
  const activeImageUrl =
    activeImageObj?.image_url && !failedImages[activeImageObj.image_url]
      ? activeImageObj.image_url
      : undefined;

  const canOptimize =
    Boolean(activeImageUrl) &&
    (activeImageUrl!.startsWith("/") ||
      activeImageUrl!.includes(".supabase.co") ||
      activeImageUrl!.includes("images.unsplash.com"));

  const displayTitle = formatSmartListingTitle(listing);
  const epics = (listing.epic_players_count || 0) + (listing.big_time_players_count || 0);
  const konami = getKonamiIdStatusInfo(listing.konami_id_status);
  const keyPlayers = (listing.key_players_list || []).filter(Boolean);
  const isAvailable = listing.status === "published";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-inspect-title"
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl h-full bg-sx-canvas border-l border-sx-border shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Drawer Bar */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-sx-border bg-sx-subtle flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded bg-sx-stone border border-sx-border text-[10.5px] font-bold uppercase text-sx-ink shrink-0">
              {getPlatformLabel(listing.platform)}
            </span>
            {currentIndex >= 0 && (
              <span className="text-[11px] font-mono text-sx-muted truncate">
                Squad {currentIndex + 1} of {allListings.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!prevListing}
              onClick={() => prevListing && onSelectListing(prevListing)}
              aria-label="Previous squad"
              className="h-8 w-8 rounded-lg border border-sx-border bg-sx-canvas text-sx-ink hover:border-sx-border-strong disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!nextListing}
              onClick={() => nextListing && onSelectListing(nextListing)}
              aria-label="Next squad"
              className="h-8 w-8 rounded-lg border border-sx-border bg-sx-canvas text-sx-ink hover:border-sx-border-strong disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close quick inspect"
              className="h-8 w-8 rounded-lg border border-sx-border bg-sx-canvas text-sx-muted hover:text-sx-ink flex items-center justify-center cursor-pointer ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Screenshot Carousel */}
          <div className="relative aspect-[4/3] rounded-xl bg-sx-stone border border-sx-border overflow-hidden">
            {activeImageUrl ? (
              <Image
                src={activeImageUrl}
                alt={displayTitle}
                fill
                sizes="(max-width: 640px) 100vw, 560px"
                unoptimized={!canOptimize}
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [activeImageUrl]: true }))
                }
                className="object-cover object-top"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-mono text-lg font-extrabold text-sx-green-text">
                {listing.overall_team_strength} OVR
              </div>
            )}

            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-black/80 border border-emerald-400/40 text-xs font-mono font-extrabold text-emerald-300">
              {listing.overall_team_strength} OVR
            </span>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setImgIdx((prev) => (prev - 1 + images.length) % images.length)
                  }
                  aria-label="Previous screenshot"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setImgIdx((prev) => (prev + 1) % images.length)}
                  aria-label="Next screenshot"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75">
                  {images.map((img, i) => (
                    <button
                      key={img.id || i}
                      type="button"
                      onClick={() => setImgIdx(i)}
                      aria-label={`View screenshot ${i + 1}`}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        i === imgIdx ? "w-5 bg-emerald-400" : "w-1.5 bg-white/50"
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Title, Price, Compare & Watchlist */}
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="quick-inspect-title"
                className="text-lg sm:text-xl font-extrabold text-sx-ink font-display leading-snug"
              >
                {displayTitle}
              </h2>
              <div className="text-right shrink-0">
                <span className="block text-xl font-extrabold font-mono text-sx-ink">
                  {formatCurrency(listing.price, listing.currency)}
                </span>
                <span className="text-[10.5px] font-mono text-sx-green-text font-semibold">
                  KES 0 buyer fee
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <CompareButton listing={listing} variant="pill" />
              <FavoriteButton
                listingId={listing.id}
                initialFavorited={initialFavorited}
                initialCount={listing.favorites_count || 0}
                statusLoading={favoriteStatusLoading}
                variant="pill"
              />
              {listing.allows_swap && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-xs font-semibold text-sx-green-text">
                  <Repeat2 className="w-3.5 h-3.5" />
                  <span>Swap Paused</span>
                </span>
              )}
              {Number(listing.views_count || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle border border-sx-border text-xs font-mono font-semibold text-sx-muted">
                  <Eye className="w-3.5 h-3.5 text-sx-green-text" />
                  <span>{Number(listing.views_count).toLocaleString("en-KE")} views</span>
                </span>
              )}
            </div>
          </div>

          {/* Core Telemetry Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Epics / Big Time
              </span>
              <span className="mt-0.5 font-bold font-mono text-sx-ink inline-flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-sx-amber-text" />
                <span>
                  {epics} ({listing.epic_players_count || 0}E /{" "}
                  {listing.big_time_players_count || 0}BT)
                </span>
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Coins &amp; GP
              </span>
              <span className="mt-0.5 font-bold font-mono text-sx-ink inline-flex items-center gap-1">
                <Coins className="w-3.5 h-3.5 text-sx-amber-text" />
                <span>
                  {formatCompactNumber(listing.coin_balance || 0)} ·{" "}
                  {formatCompactNumber(listing.gp_balance || 0)} GP
                </span>
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Manager
              </span>
              <span className="mt-0.5 block font-bold text-sx-ink truncate">
                {listing.manager_name || "Not listed"}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Playstyle
              </span>
              <span className="mt-0.5 block font-bold text-sx-ink truncate">
                {getPlaystyleLabel(listing.primary_playstyle)}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Formation &amp; Div
              </span>
              <span className="mt-0.5 font-bold font-mono text-sx-ink inline-flex items-center gap-1">
                <Trophy className="w-3 h-3 text-sx-green-text" />
                <span>
                  {listing.formation || "Custom XI"} · Div{" "}
                  {listing.highest_division || listing.current_division}
                </span>
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border">
              <span className="block text-[10px] font-mono uppercase text-sx-muted">
                Konami Status
              </span>
              <span className="mt-0.5 font-bold text-sx-green-text inline-flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                <span className="truncate">{konami.label}</span>
              </span>
            </div>
          </div>

          {/* Key Players */}
          {keyPlayers.length > 0 && (
            <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border space-y-2">
              <span className="block text-[11px] font-mono uppercase tracking-wider text-sx-muted font-bold">
                Seller-Reported Players ({keyPlayers.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {keyPlayers.map((player, i) => (
                  <Link
                    key={`${player}-${i}`}
                    href={`/browse?search=${encodeURIComponent(player)}`}
                    onClick={onClose}
                    className="px-2.5 py-1 rounded-md bg-sx-canvas border border-sx-border hover:border-sx-green text-xs font-medium text-sx-ink transition-colors"
                  >
                    {player}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Swap Compatibility Details */}
          {listing.allows_swap && (
            <div className="p-3.5 rounded-xl bg-sx-green-tint/70 border border-sx-green-border space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-sx-green-text font-bold inline-flex items-center gap-1.5">
                  <Repeat2 className="w-3.5 h-3.5" />
                  <span>Swap Preferences</span>
                </span>
                <Link
                  href={`/listings/${listing.id}`}
                  className="text-[11px] font-bold text-sx-green-text hover:underline"
                >
                  View Paused Swap Terms &rarr;
                </Link>
              </div>
              <p className="text-xs text-sx-ink leading-relaxed">
                {listing.swap_preferences?.trim() ||
                  "Seller's historical trade-in preferences are shown for context. New swap proposals and top-ups are paused."}
              </p>
            </div>
          )}

          {/* Seller Info & Notes */}
          <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {listing.seller?.username ? (
                  <Link
                    href={
                      listing.seller.public_storefront_path ||
                      getPublicStorefrontPath(listing.seller.id, listing.seller.username)
                    }
                    className="text-xs font-bold text-sx-ink hover:text-sx-green-text hover:underline"
                  >
                    @{listing.seller.username}
                  </Link>
                ) : (
                  <span className="text-xs font-bold text-sx-ink">Seller</span>
                )}
                <VerifiedSellerBadge seller={listing.seller} size="sm" showPopover={true} />
              </div>
              <span className="text-[11px] text-sx-muted inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text" />
                <span>24h Till 1572931 Escrow</span>
              </span>
            </div>

            {listing.description && (
              <p className="text-xs text-sx-muted leading-relaxed line-clamp-4 whitespace-pre-line">
                {listing.description}
              </p>
            )}
          </div>
        </div>

        {/* Sticky Footer CTAs */}
        <div className="p-4 border-t border-sx-border bg-sx-subtle flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          {isAvailable ? (
            <Link
              href={`/pay/${listing.id}`}
              className={getButtonClasses({
                variant: "primary",
                size: "md",
                className: "flex-1",
              })}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Buy · {formatCurrency(listing.price, listing.currency)}</span>
            </Link>
          ) : null}

          <Link
            href={`/listings/${listing.id}`}
            className={getButtonClasses({
              variant: isAvailable ? "outline" : "primary",
              size: "md",
              className: isAvailable ? "sm:w-auto" : "flex-1",
            })}
          >
            <span>Full Specs &amp; Chat</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
