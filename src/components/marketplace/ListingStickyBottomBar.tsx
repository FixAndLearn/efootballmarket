"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Listing } from "@/types/database";
import { formatCurrency } from "@/lib/utils";
import { BuyNowButton } from "@/components/marketplace/BuyNowButton";
import { MakeOfferButton } from "@/components/marketplace/MakeOfferButton";
import { Button } from "@/components/ui/Button";

interface ListingStickyBottomBarProps {
  listing: Listing;
  isOwner: boolean;
  checkoutBlocked: boolean;
  /** Set when the viewer owns an in-progress checkout for this listing. */
  resumeCheckoutHref?: string | null;
  targetElementId?: string;
}

/**
 * Mobile sticky action bar that automatically hides whenever the main inline
 * Purchase Card (`#listing-inline-cta`) is visible on screen — preventing
 * duplicate Buy / Bargain buttons in the viewport.
 */
export function ListingStickyBottomBar({
  listing,
  isOwner,
  checkoutBlocked,
  resumeCheckoutHref = null,
  targetElementId = "listing-inline-cta",
}: ListingStickyBottomBarProps) {
  const [inlineVisible, setInlineVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const target = document.getElementById(targetElementId);
    if (!target || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInlineVisible(entry.isIntersecting);
        }
      },
      {
        threshold: 0.15,
      }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [targetElementId]);

  return (
    <div
      aria-hidden={inlineVisible}
      className={`fixed bottom-0 left-0 right-0 z-40 bg-sx-canvas/95 backdrop-blur-md border-t border-sx-border px-4 py-2.5 lg:hidden flex items-center justify-between gap-2.5 safe-area-pb transition duration-200 ${
        inlineVisible
          ? "translate-y-full opacity-0 pointer-events-none"
          : "translate-y-0 opacity-100"
      }`}
    >
      <div className="min-w-0 shrink-0">
        <div className="flex items-center gap-1.5">
          <p className="text-[9px] font-mono uppercase text-sx-muted leading-tight">
            {resumeCheckoutHref ? "Your checkout" : checkoutBlocked ? "Checkout unavailable" : "KES 0 buyer fee"}
          </p>
          {listing.previous_price &&
            Number(listing.previous_price) > Number(listing.price || 0) && (
              <span className="px-1.5 py-0.5 rounded bg-sx-red-tint text-[9px] font-bold text-sx-red-text leading-none">
                -
                {Math.round(
                  ((Number(listing.previous_price) - Number(listing.price)) /
                    Number(listing.previous_price)) *
                    100
                )}
                %
              </span>
            )}
        </div>
        <p className="text-base font-bold font-mono text-sx-ink leading-tight whitespace-nowrap">
          {formatCurrency(listing.price, listing.currency)}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isOwner ? (
          listing.status === "published" ? (
            <Link href={`/seller/edit-listing/${listing.id}`}>
              <Button variant="gold" size="sm">
                Edit Listing
              </Button>
            </Link>
          ) : (
            <span className="px-3 py-1.5 rounded-lg bg-sx-stone border border-sx-border text-xs font-mono text-sx-muted">
              {listing.status === "sold" ? "Sold" : "In Escrow"}
            </span>
          )
        ) : listing.status !== "published" ? (
          <span className="px-3 py-1.5 rounded-lg bg-sx-stone border border-sx-border text-xs font-mono text-sx-muted">
            {listing.status === "sold" ? "Sold" : "In Escrow"}
          </span>
        ) : resumeCheckoutHref ? (
          <Link href={resumeCheckoutHref} className="px-3 py-2 rounded-lg bg-sx-green-tint border border-sx-green-border text-xs font-semibold text-sx-ink">
            Resume Checkout
          </Link>
        ) : checkoutBlocked ? (
          <Link href="/contact" className="px-3 py-2 rounded-lg bg-sx-amber-tint border border-sx-amber-border text-xs font-semibold text-sx-ink">
            Contact Escrow Desk
          </Link>
        ) : (
          <>
            <MakeOfferButton listing={listing} size="sm" />
            <BuyNowButton
              listingId={listing.id}
              priceFormatted={formatCurrency(listing.price, listing.currency)}
              compact={true}
            />
          </>
        )}
      </div>
    </div>
  );
}
