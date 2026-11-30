"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { MakeOfferModal } from "@/components/marketplace/MakeOfferModal";
import { Listing, ListingOffer } from "@/types/database";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Handshake,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { canListingBeBargained } from "@/lib/utils/listingRules";
import { getWatchedOffers } from "@/lib/notifications/browserPush";

interface MakeOfferButtonProps {
  listing: Listing;
  size?: "sm" | "md" | "lg";
  className?: string;
  variant?: "outline" | "gold" | "secondary";
  showQuickBids?: boolean;
}

function formatRemainingWindow(expiresAt?: string | null): string | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m left`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h left`;
}

export function MakeOfferButton({
  listing,
  size = "lg",
  className = "",
  variant = "outline",
  showQuickBids = false,
}: MakeOfferButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [presetPercent, setPresetPercent] = useState<10 | 15 | 20>(15);
  const { user, profile } = useAuth();
  const [activeOffer, setActiveOffer] = useState<ListingOffer | null>(null);
  const [acceptingCounter, setAcceptingCounter] = useState(false);
  const [counterError, setCounterError] = useState("");

  const bargainCheck = canListingBeBargained(listing, user?.id);

  const loadBuyerOfferForListing = useCallback(async () => {
    if (!bargainCheck.allowed) return;
    try {
      if (user) {
        const res = await fetch(`/api/offers?listingId=${encodeURIComponent(listing.id)}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          const list: ListingOffer[] = Array.isArray(data?.offers) ? data.offers : [];
          const actionable =
            list.find((o) => o.status === "accepted") ||
            list.find((o) => o.status === "countered") ||
            list.find((o) => o.status === "pending") ||
            null;
          if (actionable) {
            setActiveOffer(actionable);
            return;
          }
        }
      }

      // Guest fallback via local watched offer IDs
      const watched = getWatchedOffers().filter((w) => w.listingId === listing.id);
      for (const entry of watched.slice(0, 3)) {
        const res = await fetch(`/api/offers?offerId=${encodeURIComponent(entry.id)}`, {
          cache: "no-store",
        });
        if (!res.ok) continue;
        const data = await res.json();
        const offer = data?.offer as ListingOffer | undefined;
        if (offer && ["accepted", "countered", "pending"].includes(offer.status)) {
          setActiveOffer(offer);
          return;
        }
      }
    } catch {
      // non-blocking
    }
  }, [bargainCheck.allowed, listing.id, user]);

  useEffect(() => {
    void loadBuyerOfferForListing();
  }, [loadBuyerOfferForListing]);

  const handleAcceptCounter = async () => {
    if (!activeOffer || activeOffer.status !== "countered") return;
    setCounterError("");

    if (!user) {
      router.push(`/login?redirect=${encodeURIComponent(`/listings/${listing.id}`)}`);
      return;
    }

    setAcceptingCounter(true);
    try {
      const res = await fetch("/api/offers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_id: activeOffer.id,
          action: "buyer_accept_counter",
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/listings/${listing.id}`)}`);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Could not accept this counter-offer.");
      }
      const nextUrl =
        data.checkoutUrl ||
        `/pay/${listing.id}?offerId=${encodeURIComponent(activeOffer.id)}`;
      router.push(nextUrl);
    } catch (err: any) {
      setCounterError(err?.message || "Could not accept counter-offer.");
      setAcceptingCounter(false);
    }
  };

  // 1. If seller is the owner of this account, do not show bargaining button
  if (bargainCheck.reason === "is_owner") {
    return null;
  }

  // 2. If listing is not published (sold or in escrow), bargaining is disabled
  if (!bargainCheck.allowed) {
    return (
      <div
        className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sx-subtle border border-sx-border text-sx-muted text-xs font-semibold cursor-not-allowed select-none ${className}`}
      >
        <Lock className="w-3.5 h-3.5 text-sx-muted shrink-0" />
        <span className="truncate">
          {listing.status === "sold" ? "Account Sold" : "Under Escrow Lock"}
        </span>
      </div>
    );
  }

  const agreedPrice = Number(
    activeOffer?.offered_price ?? (activeOffer as { offer_amount?: number } | null)?.offer_amount ?? 0
  );
  const counterPrice = Number(activeOffer?.counter_price ?? 0);
  const windowLabel = formatRemainingWindow(activeOffer?.expires_at);

  // Compact sticky bottom bar mode
  if (size === "sm") {
    if (activeOffer?.status === "accepted" && agreedPrice > 0) {
      return (
        <Link href={`/pay/${listing.id}?offerId=${encodeURIComponent(activeOffer.id)}`}>
          <Button
            variant="primary"
            size="sm"
            className={`font-bold whitespace-nowrap ${className}`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 mr-1 shrink-0" />
            <span>Pay KES {agreedPrice.toLocaleString()}</span>
          </Button>
        </Link>
      );
    }

    if (activeOffer?.status === "countered" && counterPrice >= 100) {
      return (
        <Button
          variant="outline"
          size="sm"
          onClick={handleAcceptCounter}
          disabled={acceptingCounter}
          className={`font-bold border-sx-amber-border text-sx-amber-text hover:bg-sx-amber-tint whitespace-nowrap ${className}`}
        >
          {acceptingCounter ? (
            <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin shrink-0" />
          ) : (
            <Handshake className="w-3.5 h-3.5 mr-1 shrink-0" />
          )}
          <span>Accept KES {counterPrice.toLocaleString()}</span>
        </Button>
      );
    }

    return (
      <>
        <Button
          variant={variant}
          size="sm"
          onClick={() => setIsOpen(true)}
          className={`font-bold border-sx-amber-border text-sx-amber-text hover:bg-sx-amber-tint hover:border-amber-400 active:scale-95 transition whitespace-nowrap ${className}`}
        >
          <Handshake className="w-3.5 h-3.5 mr-1.5 text-sx-amber-text shrink-0" />
          <span>Bargain</span>
        </Button>

        {isOpen && (
          <MakeOfferModal
            listing={listing}
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            buyerId={user?.id}
            buyerDefaultName={
              profile?.first_name
                ? `${profile.first_name} ${profile.last_name || ""}`.trim()
                : profile?.username || ""
            }
            buyerDefaultPhone={profile?.phone_number || ""}
            onSubmitted={(offer) => {
              if (offer) setActiveOffer(offer);
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="w-full space-y-2">
      {activeOffer?.status === "accepted" && agreedPrice > 0 && (
        <div className="p-3.5 rounded-xl bg-sx-green-tint border border-sx-green-border space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-sx-green-text">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Offer Accepted: KES {agreedPrice.toLocaleString()}</span>
            </span>
            {windowLabel && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-sx-green-text">
                <Clock className="w-3 h-3" />
                {windowLabel}
              </span>
            )}
          </div>
          <Link
            href={`/pay/${listing.id}?offerId=${encodeURIComponent(activeOffer.id)}`}
            className="block"
          >
            <Button variant="primary" size="md" className="w-full font-bold">
              <ShieldCheck className="w-4 h-4 mr-1.5" />
              <span>Checkout Accepted Price (KES {agreedPrice.toLocaleString()})</span>
            </Button>
          </Link>
        </div>
      )}

      {activeOffer?.status === "countered" && counterPrice >= 100 && (
        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-sx-amber-text">
              <Handshake className="w-4 h-4 shrink-0" />
              <span>Seller Countered: KES {counterPrice.toLocaleString()}</span>
            </span>
            {windowLabel && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-sx-amber-text">
                <Clock className="w-3 h-3" />
                {windowLabel}
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="gold"
            size="md"
            className="w-full font-bold"
            onClick={handleAcceptCounter}
            isLoading={acceptingCounter}
          >
            <ShieldCheck className="w-4 h-4 mr-1.5" />
            <span>
              {user
                ? `Accept & Pay KES ${counterPrice.toLocaleString()}`
                : `Sign In to Accept KES ${counterPrice.toLocaleString()}`}
            </span>
          </Button>
          {counterError && (
            <p className="text-[11px] text-sx-red-text flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{counterError}</span>
            </p>
          )}
        </div>
      )}

      <Button
        variant={variant}
        size={size}
        onClick={() => {
          setPresetPercent(15);
          setIsOpen(true);
        }}
        className={`font-bold border-sx-amber-border text-sx-amber-text hover:bg-sx-amber-tint hover:border-amber-400 active:scale-95 transition whitespace-nowrap ${className}`}
      >
        <Handshake className="w-3.5 h-3.5 sm:w-4 sm:h-4 mr-1.5 text-sx-amber-text shrink-0" />
        <span>
          {activeOffer?.status === "pending"
            ? `Offer Pending (KES ${agreedPrice.toLocaleString()}) · Update`
            : activeOffer?.status === "accepted" || activeOffer?.status === "countered"
            ? "Send Revised Offer"
            : "Bargain / Make Offer"}
        </span>
      </Button>

      {showQuickBids && !activeOffer && Number(listing.price || 0) >= 200 && (
        <div className="grid grid-cols-2 gap-2">
          {([10, 15] as const).map((pct) => {
            const bidKes = Math.max(100, Math.round(Number(listing.price) * (1 - pct / 100)));
            return (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  setPresetPercent(pct);
                  setIsOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-sx-stone hover:bg-sx-amber-tint border border-sx-border hover:border-sx-amber-border text-[11px] font-semibold text-sx-ink hover:text-sx-amber-text transition-colors cursor-pointer flex items-center justify-between gap-1"
              >
                <span>Bid -{pct}%</span>
                <span className="font-mono font-bold">
                  KES {bidKes.toLocaleString("en-KE")}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {isOpen && (
        <MakeOfferModal
          listing={listing}
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          buyerId={user?.id}
          initialPresetPercent={presetPercent}
          buyerDefaultName={
            profile?.first_name
              ? `${profile.first_name} ${profile.last_name || ""}`.trim()
              : profile?.username || ""
          }
          buyerDefaultPhone={profile?.phone_number || ""}
          onSubmitted={(offer) => {
            if (offer) setActiveOffer(offer);
          }}
        />
      )}
    </div>
  );
}
