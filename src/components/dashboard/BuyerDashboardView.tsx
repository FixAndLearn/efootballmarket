"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  ShoppingBag,
  ArrowRight,
  ShieldCheck,
  Search,
  Tag,
  MessageCircle,
  Clock,
  KeyRound,
  CheckCircle2,
  ShieldAlert,
  Heart,
  XCircle,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ListingCard } from "@/components/marketplace/ListingCard";
import { formatCurrency, getPlatformLabel } from "@/lib/utils";
import { Listing, Order } from "@/types/database";

interface BuyerOfferItem {
  id: string;
  listing_id: string;
  offer_amount: number;
  counter_price?: number | null;
  expires_at?: string | null;
  currency: string;
  message: string | null;
  status: string;
  created_at: string;
  listing?: {
    id: string;
    title: string;
    price: number;
    platform: string;
    overall_team_strength: number;
  } | null;
}

interface BuyerDashboardViewProps {
  orders: Order[];
  myOffers?: BuyerOfferItem[];
  savedListings?: Listing[];
  ratedOrderIds?: string[];
}

type StatusFilter = "all" | "action_needed" | "active" | "completed" | "cancelled";

export const BuyerDashboardView: React.FC<BuyerDashboardViewProps> = ({
  orders,
  myOffers = [],
  savedListings = [],
  ratedOrderIds = [],
}) => {
  const router = useRouter();
  const ratedOrderIdSet = useMemo(() => new Set(ratedOrderIds), [ratedOrderIds]);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmCancelOrder, setConfirmCancelOrder] = useState<Order | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [cancelNotice, setCancelNotice] = useState("");
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const [offerActionError, setOfferActionError] = useState("");

  useEffect(() => {
    if (!confirmCancelOrder || cancellingOrderId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmCancelOrder(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmCancelOrder, cancellingOrderId]);

  const acceptSellerCounterOffer = async (offer: BuyerOfferItem) => {
    setAcceptingOfferId(offer.id);
    setOfferActionError("");
    try {
      const res = await fetch("/api/offers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_id: offer.id,
          action: "buyer_accept_counter",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not accept this counter-offer.");
      }
      const nextUrl =
        data.checkoutUrl ||
        `/pay/${offer.listing_id}?offerId=${encodeURIComponent(offer.id)}`;
      router.push(nextUrl);
    } catch (err: any) {
      setOfferActionError(err?.message || "Could not accept counter-offer.");
      setAcceptingOfferId(null);
    }
  };

  const executeCancelUnpaidOrder = async (order: Order) => {
    setCancellingOrderId(order.id);
    setCancelError("");
    setCancelNotice("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_unpaid" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.error || "Could not cancel this order.");
      }

      setConfirmCancelOrder(null);
      setCancelNotice(`Order #${order.order_number} was cancelled. No payment was taken.`);
      router.refresh();
    } catch (error) {
      setConfirmCancelOrder(null);
      setCancelError(error instanceof Error ? error.message : "Could not cancel this order.");
    } finally {
      setCancellingOrderId(null);
    }
  };

  const actionNeededCount = useMemo(
    () =>
      orders.filter((o) =>
        ["payment_pending", "seller_delivered", "buyer_reviewing", "recall_window"].includes(o.status)
      ).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (filter === "action_needed") {
        if (!["payment_pending", "seller_delivered", "buyer_reviewing", "recall_window"].includes(order.status)) {
          return false;
        }
      } else if (filter === "active") {
        if (
          ![
            "payment_pending",
            "escrow_locked",
            "seller_delivered",
            "buyer_reviewing",
            "recall_window",
            "disputed",
          ].includes(order.status)
        ) {
          return false;
        }
      } else if (filter === "completed") {
        if (order.status !== "completed") return false;
      } else if (filter === "cancelled") {
        if (!["cancelled", "refunded"].includes(order.status)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = order.listing?.title?.toLowerCase().includes(q);
        const matchesOrderNum = order.order_number?.toLowerCase().includes(q);
        const matchesSeller = order.seller?.username?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesOrderNum && !matchesSeller) return false;
      }

      return true;
    });
  }, [orders, filter, searchQuery]);

  const getOrderBadge = (status: string) => {
    switch (status) {
      case "payment_pending":
        return {
          label: "Pay M-Pesa Deposit",
          cls: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border",
          cta: "Pay via M-Pesa",
          urgent: true,
          icon: Clock,
        };
      case "escrow_locked":
        return {
          label: "Escrow Locked · Seller Delivering",
          cls: "bg-sx-green-tint text-sx-green-text border-sx-green-border",
          cta: "Open Order Room",
          urgent: false,
          icon: ShieldCheck,
        };
      case "seller_delivered":
      case "buyer_reviewing":
        return {
          label: "Credentials Ready · Inspect Now",
          cls: "bg-sx-info-tint text-sx-info-text border-sx-info-border",
          cta: "Inspect & Verify Squad",
          urgent: true,
          icon: KeyRound,
        };
      case "recall_window":
        return {
          label: "7-Day Recall Hold Active",
          cls: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border",
          cta: "Inspect / Report Recall",
          urgent: true,
          icon: ShieldCheck,
        };
      case "completed":
        return {
          label: "Completed",
          cls: "bg-sx-green-tint text-sx-green-text border-sx-green-border",
          cta: "View Order Record",
          urgent: false,
          icon: CheckCircle2,
        };
      case "disputed":
        return {
          label: "Dispute Active",
          cls: "bg-sx-red-tint text-sx-red-text border-sx-red-border",
          cta: "Open Dispute Room",
          urgent: true,
          icon: ShieldAlert,
        };
      case "refunded":
        return {
          label: "Refund Approved · Manual Transfer Unconfirmed",
          cls: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border",
          cta: "View Order Status",
          urgent: false,
          icon: Clock,
        };
      case "cancelled":
        return {
          label: "Cancelled",
          cls: "bg-sx-stone text-sx-muted border-sx-border",
          cta: "View Order",
          urgent: false,
          icon: Clock,
        };
      default:
        return {
          label: status.replace(/_/g, " ").toUpperCase(),
          cls: "bg-sx-stone text-sx-muted border-sx-border",
          cta: "View Order",
          urgent: false,
          icon: Clock,
        };
    }
  };

  return (
    <div className="space-y-8">
      {/* Orders Section */}
      <div className="rounded-xl bg-sx-canvas border border-sx-border overflow-hidden">
        {/* Filter & Search Toolbar */}
        <div className="p-4 sm:p-5 border-b border-sx-border flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
            {(
              [
                { id: "all", label: `All (${orders.length})` },
                {
                  id: "action_needed",
                  label: `Action Needed (${actionNeededCount})`,
                },
                { id: "active", label: "Active Escrow" },
                { id: "completed", label: "Completed" },
                { id: "cancelled", label: "Closed (Cancelled / Refund)" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                  filter === tab.id
                    ? "bg-sx-contrast text-sx-contrast-fg"
                    : "bg-sx-stone text-sx-muted hover:text-sx-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search order # or squad..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-sx-stone border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </div>
        </div>

        {cancelNotice && (
          <div role="status" className="mx-4 mt-4 rounded-lg border border-sx-green-border bg-sx-green-tint p-3 text-xs text-sx-green-text">
            {cancelNotice}
          </div>
        )}
        {cancelError && (
          <div role="alert" className="mx-4 mt-4 rounded-lg border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">
            {cancelError}
          </div>
        )}

        {/* Order Rows */}
        {orders.length === 0 ? (
          <div className="p-10 sm:p-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-sx-stone border border-sx-border mx-auto flex items-center justify-center text-sx-muted">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink font-display">No Orders Yet</h3>
              <p className="text-xs text-sx-muted max-w-sm mx-auto mt-1">
                Buyer protection applies to orders from published listings paid through marketplace checkout, with KES 0 extra buyer fees.
              </p>
            </div>
            <Link href="/browse" className="inline-block">
              <Button variant="primary" size="md">
                Explore Squad Listings
              </Button>
            </Link>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-sx-ink">No matching orders</p>
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setSearchQuery("");
              }}
              className="text-xs font-bold text-sx-green-text hover:underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-sx-border">
            {filteredOrders.map((order) => {
              const primaryImage =
                order.listing?.images?.find((img) => img.is_primary)?.image_url ||
                order.listing?.images?.[0]?.image_url;
              const badge = getOrderBadge(order.status);
              const BadgeIcon = badge.icon;

              return (
                <div
                  key={order.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-sx-subtle transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <Link
                      href={`/orders/${order.id}`}
                      className="relative w-20 h-16 rounded-lg overflow-hidden bg-sx-stone border border-sx-border shrink-0 block"
                    >
                      {primaryImage ? (
                        <Image
                          src={primaryImage}
                          alt={order.listing?.title || "Squad"}
                          fill
                          unoptimized
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-sx-green-text">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                      )}
                    </Link>

                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-mono font-bold text-sx-muted">
                          #{order.order_number}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${badge.cls}`}
                        >
                          <BadgeIcon className="w-3 h-3" />
                          <span>{badge.label}</span>
                        </span>
                      </div>

                      <Link
                        href={`/orders/${order.id}`}
                        className="text-sm sm:text-base font-bold text-sx-ink hover:text-sx-green-text transition-colors line-clamp-1 block"
                      >
                        {order.listing?.title || "eFootball Squad Order"}
                      </Link>

                      <p className="text-xs text-sx-muted">
                        Seller:{" "}
                        <span className="font-medium text-sx-ink-soft">
                          {order.seller?.username || "Seller"}
                        </span>{" "}
                        ·{" "}
                        {new Date(order.created_at).toLocaleDateString("en-KE", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-sx-border shrink-0">
                    <div className="text-left sm:text-right">
                      <p className="text-sm sm:text-base font-extrabold font-mono text-sx-ink">
                        {formatCurrency(order.total_amount, order.currency)}
                      </p>
                      <span className="text-[11px] text-sx-green-text font-medium">
                        KES 0 buyer fee
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {order.status !== "payment_pending" && (
                        <Link
                          href={`/orders/${order.id}/chat`}
                          title="Open Dedicated Order Chat"
                          className="h-9 px-3 rounded-lg bg-sx-stone hover:bg-sx-elevated border border-sx-border inline-flex items-center gap-1.5 text-xs font-bold text-sx-ink hover:text-sx-green-text transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-sx-green-text" />
                          <span>Chat</span>
                        </Link>
                      )}
                      {(order.status === "recall_window" || order.status === "completed") && (
                        ratedOrderIdSet.has(order.id) ? (
                          <span className="h-9 px-3 rounded-lg bg-sx-green-tint border border-sx-green-border inline-flex items-center gap-1.5 text-xs font-bold text-sx-green-text">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Rated</span>
                          </span>
                        ) : (
                          <Link
                            href={`/orders/${order.id}#rating`}
                            className="h-9 px-3 rounded-lg bg-sx-amber-tint hover:bg-sx-elevated border border-sx-amber-border inline-flex items-center gap-1.5 text-xs font-bold text-sx-amber-text transition-colors"
                          >
                            <span>Rate Seller</span>
                          </Link>
                        )
                      )}
                      <Link href={`/orders/${order.id}`}>
                        <Button
                          variant={badge.urgent ? "primary" : "secondary"}
                          size="sm"
                        >
                          <span>{badge.cta}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                      {order.status === "payment_pending" && (
                        <button
                          type="button"
                          title="Available only before an M-Pesa payment attempt has started"
                          aria-label={`Cancel unpaid order ${order.order_number}`}
                          disabled={cancellingOrderId === order.id}
                          onClick={() => {
                            setCancelError("");
                            setConfirmCancelOrder(order);
                          }}
                          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-sx-border px-3 py-2 text-xs font-bold text-sx-red-text hover:bg-sx-red-tint disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {cancellingOrderId === order.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <XCircle className="h-4 w-4" />
                          )}
                          <span>{cancellingOrderId === order.id ? "Cancelling…" : "Cancel order"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Price Offers Section */}
      {myOffers.length > 0 && (
        <div className="rounded-xl bg-sx-canvas border border-sx-border overflow-hidden">
          <div className="px-5 py-4 border-b border-sx-border flex items-center justify-between">
            <h2 className="text-sm font-bold text-sx-ink font-display flex items-center gap-2">
              <Tag className="w-4 h-4 text-sx-green-text" />
              <span>Submitted Price Offers ({myOffers.length})</span>
            </h2>
          </div>

          <div className="divide-y divide-sx-border">
            {offerActionError && (
              <div className="px-5 py-3 bg-sx-red-tint border-b border-sx-red-border text-xs text-sx-red-text font-medium">
                {offerActionError}
              </div>
            )}
            {myOffers.map((offer) => {
              const isCountered =
                offer.status === "countered" && Number(offer.counter_price || 0) >= 100;
              const isExpired = offer.status === "expired";
              const expiryLabel = (() => {
                if (!offer.expires_at) return null;
                const ms = Date.parse(offer.expires_at) - Date.now();
                if (!Number.isFinite(ms) || ms <= 0) return null;
                const mins = Math.floor(ms / 60_000);
                return mins < 60 ? `${Math.max(1, mins)}m left` : `${Math.floor(mins / 60)}h left`;
              })();

              return (
              <div
                key={offer.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        offer.status === "accepted"
                          ? "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                          : offer.status === "declined"
                          ? "bg-sx-red-tint text-sx-red-text border-sx-red-border"
                          : isExpired
                          ? "bg-sx-stone text-sx-muted border-sx-border"
                          : "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border"
                      }`}
                    >
                      {offer.status === "accepted"
                        ? "Accepted · Ready for Checkout"
                        : isCountered
                        ? `Seller Countered: ${formatCurrency(Number(offer.counter_price), offer.currency)}`
                        : offer.status === "declined"
                        ? "Declined"
                        : isExpired
                        ? "Expired"
                        : "Awaiting Seller Reply"}
                    </span>
                    {expiryLabel && (offer.status === "accepted" || isCountered) && (
                      <span className="text-[11px] font-mono font-bold text-sx-amber-text">
                        {expiryLabel}
                      </span>
                    )}
                    {offer.listing && (
                      <span className="text-[11px] text-sx-muted font-mono">
                        {getPlatformLabel(offer.listing.platform)} ·{" "}
                        {offer.listing.overall_team_strength} OVR
                      </span>
                    )}
                  </div>

                  <Link
                    href={offer.listing ? `/listings/${offer.listing.id}` : "/browse"}
                    className="text-sm font-bold text-sx-ink hover:text-sx-green-text transition-colors block"
                  >
                    {offer.listing?.title || "Squad Listing"}
                  </Link>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="text-left sm:text-right">
                    <span className="text-[11px] text-sx-muted block">
                      {isCountered ? "Counter Price" : "Your Offer"}
                    </span>
                    <span className="text-sm font-extrabold font-mono text-sx-green-text">
                      {formatCurrency(
                        isCountered ? Number(offer.counter_price) : offer.offer_amount,
                        offer.currency
                      )}
                    </span>
                  </div>

                  {offer.listing && (
                    isCountered ? (
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        isLoading={acceptingOfferId === offer.id}
                        onClick={() => void acceptSellerCounterOffer(offer)}
                      >
                        Accept &amp; Pay
                      </Button>
                    ) : (
                      <Link
                        href={
                          offer.status === "accepted"
                            ? `/pay/${offer.listing.id}?offerId=${encodeURIComponent(offer.id)}`
                            : `/listings/${offer.listing.id}`
                        }
                      >
                        <Button
                          variant={offer.status === "accepted" ? "primary" : "secondary"}
                          size="sm"
                        >
                          {offer.status === "accepted" ? "Checkout Now" : "View Squad"}
                        </Button>
                      </Link>
                    )
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Squads Watchlist Section */}
      <div className="rounded-xl bg-sx-canvas border border-sx-border overflow-hidden">
        <div className="px-5 py-4 border-b border-sx-border flex items-center justify-between">
          <h2 className="text-sm font-bold text-sx-ink font-display flex items-center gap-2">
            <Heart className="w-4 h-4 text-sx-red-text fill-current" />
            <span>Saved Squads Watchlist ({savedListings.length})</span>
          </h2>
          <Link
            href="/browse"
            className="text-xs font-semibold text-sx-green-text hover:underline"
          >
            Browse More &rarr;
          </Link>
        </div>

        {savedListings.length === 0 ? (
          <div className="p-8 text-center text-xs text-sx-muted">
            Tap the heart icon on any squad in the marketplace to save it to your watchlist.
          </div>
        ) : (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {savedListings.map((item) => (
              <ListingCard key={item.id} listing={item} />
            ))}
          </div>
        )}
      </div>

      {/* In-Page Confirm Cancel Modal (replaces native browser confirm) */}
      {confirmCancelOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-order-modal-title"
          onClick={() => {
            if (!cancellingOrderId) setConfirmCancelOrder(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-sx-canvas border border-sx-border shadow-floating p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sx-red-tint border border-sx-red-border flex items-center justify-center text-sx-red-text shrink-0">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="cancel-order-modal-title" className="text-base font-bold text-sx-ink font-display">
                    Cancel Unpaid Order #{confirmCancelOrder.order_number}?
                  </h3>
                  <p className="text-xs text-sx-muted">
                    {formatCurrency(confirmCancelOrder.total_amount, confirmCancelOrder.currency)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cancellation dialog"
                disabled={Boolean(cancellingOrderId)}
                onClick={() => setConfirmCancelOrder(null)}
                className="p-1.5 rounded-lg text-sx-muted hover:text-sx-ink hover:bg-sx-stone transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border text-xs text-sx-ink-soft leading-relaxed">
              <p className="font-semibold text-sx-ink mb-1">
                {confirmCancelOrder.listing?.title || "eFootball Squad Order"}
              </p>
              <p>
                You can cancel unpaid orders only before an M-Pesa STK payment attempt has started. No funds have been deducted and the squad will be released back to the marketplace.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={Boolean(cancellingOrderId)}
                onClick={() => setConfirmCancelOrder(null)}
              >
                Keep Order
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={cancellingOrderId === confirmCancelOrder.id}
                onClick={() => void executeCancelUnpaidOrder(confirmCancelOrder)}
                className="bg-sx-red hover:opacity-90 text-white font-bold"
              >
                Confirm Cancellation
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
