"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { Button } from "@/components/ui/Button";
import { DetailTabLink } from "@/components/ui/DetailTabLink";
import {
  formatCurrency,
  formatSmartListingTitle,
  getKonamiIdStatusInfo,
  getPlatformLabel,
  getPlaystyleLabel,
} from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { getPublicStorefrontPath, sanitizePublicUsername } from "@/lib/security/publicSanitizer";
import type { SquadValueIndexResult } from "@/lib/marketplace/fairValue";
import { Listing, ListingOffer } from "@/types/database";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Lock,
  ArrowRight,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  Clock,
  Tag,
  MessageCircle,
  Award,
  RefreshCw,
  Receipt,
  BadgeCheck,
} from "lucide-react";

export interface ActivePendingCheckoutOrder {
  id: string;
  order_number: string;
  total_amount: number;
  created_at: string;
  checkout_request_id?: string | null;
  hasPaymentAttempt?: boolean;
  /**
   * True when the order carries at least one attempt that is NOT a proven
   * pre-provider failure (an active STK, a Manual Till intent, a receipted or
   * ambiguous attempt). Such an order must be reconciled, not re-paid. A clean
   * atomic v2 order (zero attempts, or only proven pre-provider failures) is
   * false and may be completed/retried; the server re-verifies on every attempt.
   */
  hasUnresolvedAttempt?: boolean;
}

interface DirectCheckoutFormProps {
  listing: Listing;
  currentUserId?: string;
  currentUserPhone?: string;
  currentUserName?: string;
  activePendingOrder?: ActivePendingCheckoutOrder | null;
  autoDetectedOffer?: ListingOffer | null;
  valueIndex?: SquadValueIndexResult | null;
  fairValueLabel?: string | null;
}

export function DirectCheckoutForm({
  listing,
  currentUserId,
  currentUserPhone = "",
  currentUserName = "",
  activePendingOrder = null,
  autoDetectedOffer = null,
  valueIndex = null,
  fairValueLabel = null,
}: DirectCheckoutFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const explicitOfferId = searchParams.get("offerId") || searchParams.get("offer");
  const offerId = explicitOfferId || null;

  const [paymentMethod, setPaymentMethod] = useState<"stk" | "manual">("stk");
  const [phoneNumber, setPhoneNumber] = useState(currentUserPhone);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [manualReserving, setManualReserving] = useState(false);
  // Start locked only when the resumed order already carries an unresolved
  // attempt. A clean order (or a fresh checkout) starts unlocked; the server
  // re-verifies safety on every attempt and tells us if a retry is allowed.
  const [checkoutAttemptUncertain, setCheckoutAttemptUncertain] = useState(
    Boolean(activePendingOrder?.hasUnresolvedAttempt)
  );
  const [error, setError] = useState("");
  const [copiedField, setCopiedField] = useState<"" | "link" | "till" | "amount">("");

  const [activeOrderState, setActiveOrderState] = useState<ActivePendingCheckoutOrder | null>(
    activePendingOrder
  );
  useEffect(() => {
    setActiveOrderState(activePendingOrder);
    setCheckoutAttemptUncertain(Boolean(activePendingOrder?.hasUnresolvedAttempt));
  }, [activePendingOrder]);

  const [activeOffer, setActiveOffer] = useState<ListingOffer | null>(() =>
    !explicitOfferId && autoDetectedOffer?.status === "accepted" ? autoDetectedOffer : null
  );
  const [counterOfferPending, setCounterOfferPending] = useState<ListingOffer | null>(() =>
    !explicitOfferId && autoDetectedOffer?.status === "countered" ? autoDetectedOffer : null
  );
  const [acceptingCounter, setAcceptingCounter] = useState(false);
  const [offerLoadComplete, setOfferLoadComplete] = useState(!offerId);
  const [invalidOfferMessage, setInvalidOfferMessage] = useState("");

  const [stkStatus, setStkStatus] = useState<"idle" | "polling" | "confirmed" | "failed">("idle");
  const [checkoutRequestId, setCheckoutRequestId] = useState(
    activePendingOrder?.checkout_request_id || ""
  );
  const [createdOrderId, setCreatedOrderId] = useState(activePendingOrder?.id || "");
  const [createdOrderNumber, setCreatedOrderNumber] = useState(
    activePendingOrder?.order_number || ""
  );
  const [manualOrderReadyId, setManualOrderReadyId] = useState("");
  const [manualReadyAmount, setManualReadyAmount] = useState<number | null>(null);
  const [countdown, setCountdown] = useState(60);
  const [checkingNow, setCheckingNow] = useState(false);

  const completedRef = useRef(false);
  const handlePaymentConfirmed = useCallback(
    (targetOrderId?: string) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setStkStatus("confirmed");
      const destinationId = targetOrderId || createdOrderId;
      setTimeout(() => {
        if (destinationId) {
          router.push(`/orders/${destinationId}`);
        }
      }, 1200);
    },
    [createdOrderId, router]
  );

  // Manual Till receipt verification state
  const [manualReceiptCode, setManualReceiptCode] = useState("");
  const [receiptSubmitting, setReceiptSubmitting] = useState(false);
  const [receiptResult, setReceiptResult] = useState<{
    status: "completed" | "pending_verification";
    message: string;
    receiptNumber: string;
  } | null>(null);
  // Never restore Till details from an old payment row. A stored intent does
  // not prove the original instructions were received or that no transfer is
  // still in flight. Only the successful response that just created this order
  // and its durable attempt can show the number and amount on this page.
  const manualInstructionsReady = Boolean(createdOrderId &&
    manualOrderReadyId === createdOrderId && manualReadyAmount !== null &&
    manualReadyAmount > 0 && !receiptResult);

  // Restore saved checkout draft if guest signed in and returned
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`efm_checkout_draft_${listing.id}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.phoneNumber) {
          setPhoneNumber((prev) => prev || String(parsed.phoneNumber));
        }
        if (parsed?.paymentMethod === "manual" || parsed?.paymentMethod === "stk") {
          setPaymentMethod(parsed.paymentMethod);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [listing.id]);

  // Verify explicit ?offerId= when present in query string
  useEffect(() => {
    if (!offerId) {
      setOfferLoadComplete(true);
      setInvalidOfferMessage("");
      return;
    }

    let isMounted = true;
    setOfferLoadComplete(false);
    setInvalidOfferMessage("");
    setCounterOfferPending(null);
    fetch(`/api/offers?offerId=${encodeURIComponent(offerId)}`)
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(({ ok, data }) => {
        if (!isMounted) return;
        const offer = data?.offer;
        const expiresAt = offer?.expires_at ? Date.parse(offer.expires_at) : NaN;
        if (!ok || !offer) {
          setInvalidOfferMessage(
            "This offer could not be verified. Return to the listing or continue at standard ask price."
          );
        } else if (
          offer.status === "countered" &&
          Number(offer.counter_price) >= 100 &&
          Number.isFinite(expiresAt) &&
          expiresAt > Date.now()
        ) {
          setCounterOfferPending(offer);
        } else if (
          offer.status !== "accepted" ||
          !Number.isFinite(expiresAt) ||
          expiresAt <= Date.now()
        ) {
          setInvalidOfferMessage(
            "This offer is not accepted or has expired. Return to the listing before paying."
          );
        } else {
          setActiveOffer(offer);
          if (offer.buyer_phone && normalizePhoneNumber(offer.buyer_phone).isValid) {
            setPhoneNumber((prev) => prev || offer.buyer_phone);
          }
        }
      })
      .catch(() => {
        if (isMounted) {
          setInvalidOfferMessage(
            "This offer could not be verified. Return to the listing before paying."
          );
        }
      })
      .finally(() => {
        if (isMounted) setOfferLoadComplete(true);
      });

    return () => {
      isMounted = false;
    };
  }, [offerId]);

  // An order status change is not a provider receipt (and orders are not in
  // the Realtime publication). The status endpoint checks settlement evidence.
  // Live STK polling loop
  useEffect(() => {
    if (stkStatus !== "polling" || !checkoutRequestId) return;

    const timerInterval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timerInterval);
          clearInterval(pollInterval);
          setStkStatus("failed");
          setError(
            "The 60-second timer ended without confirmation; it does not prove the transfer failed. Do not pay again. Check the original payment status or submit your existing receipt."
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payments/status?checkoutRequestId=${encodeURIComponent(checkoutRequestId)}${
            createdOrderId ? `&orderId=${encodeURIComponent(createdOrderId)}` : ""
          }`
        );
        if (!res.ok) return;
        const data = await res.json();

        if (data.status === "completed") {
          clearInterval(pollInterval);
          clearInterval(timerInterval);
          handlePaymentConfirmed(createdOrderId);
        } else if (data.status === "failed") {
          clearInterval(pollInterval);
          clearInterval(timerInterval);
          setStkStatus("failed");
          setError(`${data.resultDesc || "The original STK prompt was not confirmed."} This does not prove no other Till transfer occurred. Do not pay again; contact the Escrow Desk if you transferred.`);
        }
      } catch {
        // continue polling
      }
    }, 3000);

    return () => {
      clearInterval(pollInterval);
      clearInterval(timerInterval);
    };
  }, [stkStatus, checkoutRequestId, createdOrderId, handlePaymentConfirmed]);

  const isOwner = Boolean(currentUserId && currentUserId === listing.seller_id);
  const isAvailable = listing.status === "published";

  const resolvedOfferPrice = activeOffer ? Number(activeOffer.offered_price) : 0;
  const payablePrice =
    resolvedOfferPrice > 0 && resolvedOfferPrice < Number(listing.price)
      ? resolvedOfferPrice
      : Number(listing.price);
  const isDiscounted = Boolean(
    activeOffer &&
      activeOffer.status === "accepted" &&
      resolvedOfferPrice > 0 &&
      resolvedOfferPrice < Number(listing.price)
  );
  const activeOfferEffectiveId = activeOffer?.id || undefined;

  const primaryImage =
    listing.images?.find((img) => img.is_primary)?.image_url || listing.images?.[0]?.image_url;
  const sellerUsername = sanitizePublicUsername(listing.seller?.username);
  const sellerPath =
    listing.seller?.public_storefront_path ||
    getPublicStorefrontPath(listing.seller_id, listing.seller?.username);
  const salesCount = Number(listing.seller?.completed_sales_count || 0);
  const konamiInfo = getKonamiIdStatusInfo(listing.konami_id_status);
  const epicsTotal = (listing.epic_players_count || 0) + (listing.big_time_players_count || 0);

  const persistDraft = (nextMethod = paymentMethod) => {
    try {
      sessionStorage.setItem(
        `efm_checkout_draft_${listing.id}`,
        JSON.stringify({ phoneNumber, paymentMethod: nextMethod })
      );
    } catch {
      // ignore storage errors
    }
  };

  const copyValue = (value: string, key: "link" | "till" | "amount") => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField(""), 2200);
    }
  };

  if (isOwner) {
    const isSold = listing.status === "sold";
    const isInEscrow = listing.status === "in_escrow";

    return (
      <div className="w-full max-w-lg mx-auto p-7 rounded-2xl bg-sx-canvas border border-sx-border text-center space-y-4 shadow-panel">
        <div className="w-12 h-12 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-xl font-bold text-sx-ink font-display">
          {isSold
            ? "Squad Sold & Delivered"
            : isInEscrow
            ? "Squad Locked in Active Escrow"
            : "This Is Your Own Listing"}
        </h2>
        <p className="text-xs sm:text-sm text-sx-muted max-w-sm mx-auto leading-relaxed">
          {isSold
            ? "This squad has already been transferred to a buyer."
            : isInEscrow
            ? "This squad is currently locked in an active escrow order."
            : "Share this direct checkout link with buyers on WhatsApp so they can pay directly into Till 1572931."}
        </p>
        <div className="pt-2 flex flex-wrap justify-center gap-2.5">
          {!isSold && !isInEscrow && (
            <>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() =>
                  copyValue(
                    typeof window !== "undefined" ? window.location.href : `/pay/${listing.id}`,
                    "link"
                  )
                }
              >
                {copiedField === "link" ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Checkout Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy Buyer Checkout Link</span>
                  </>
                )}
              </Button>
              <Link href={`/seller/edit-listing/${listing.id}`}>
                <Button variant="outline" size="md">
                  Edit Listing
                </Button>
              </Link>
            </>
          )}
          <Link href="/dashboard/seller">
            <Button variant="ghost" size="md">
              Seller Dashboard
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  if (!isAvailable) {
    return (
      <div className="w-full max-w-lg mx-auto p-7 rounded-2xl bg-sx-canvas border border-sx-border text-center space-y-4 shadow-panel">
        <div className="w-12 h-12 rounded-full bg-sx-stone border border-sx-border text-sx-muted flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-xl font-bold text-sx-ink font-display">
          {listing.status === "sold" ? "Squad Already Sold" : "Locked in Active Escrow"}
        </h2>
        <p className="text-xs sm:text-sm text-sx-muted max-w-sm mx-auto leading-relaxed">
          {listing.status === "sold"
            ? "This squad has already been purchased and verified by another buyer."
            : "Another buyer has funded Till 1572931 and is currently in the 24-hour inspection window."}
        </p>
        <div className="pt-2">
          <Link href="/browse">
            <Button variant="primary" size="md">
              Browse Available Squads
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const resolvedOfferQuery = activeOfferEffectiveId || offerId;
  const returnPath = `/pay/${listing.id}${
    resolvedOfferQuery ? `?offerId=${encodeURIComponent(resolvedOfferQuery)}` : ""
  }`;
  const loginHref = `/login?redirect=${encodeURIComponent(returnPath)}`;
  const registerHref = `/register?redirect=${encodeURIComponent(returnPath)}`;

  const normalizedPhone = normalizePhoneNumber(phoneNumber);
  const isKenyanMpesaPhone = normalizedPhone.isValid && /^254[17]\d{8}$/.test(normalizedPhone.digits);
  const showPhoneFeedback =
    phoneTouched || phoneNumber.trim().length >= 9;

  const resolvedBuyerName = currentUserName.trim() || "Verified Buyer";

  const handleTriggerPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setPhoneTouched(true);
    persistDraft("stk");
    completedRef.current = false;

    if (!currentUserId) {
      router.push(loginHref);
      return;
    }

    if (!isKenyanMpesaPhone) {
      setError("Enter a valid Kenyan mobile number (e.g. 0712 345 678 or 0110 123 456).");
      return;
    }
    if (checkoutAttemptUncertain) {
      setError("An earlier checkout for this squad may still settle. Do not request another STK prompt; check your Order Room or ask the Escrow Desk to reconcile any transfer.");
      return;
    }

    setLoading(true);
    // The outcome starts unknown. Only a structured server response can prove it
    // is safe to retry; a lost network response keeps this tab locked.
    let retrySafe = false;
    try {
      const res = await fetch("/api/payments/direct-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: listing.id,
          phoneNumber: normalizedPhone.digits,
          buyerName: resolvedBuyerName,
          offerId: activeOfferEffectiveId,
          paymentMode: "stk",
        }),
      });

      let data: any = null;
      try { data = await res.json(); } catch { data = null; }

      if (res.status === 401 || data?.requiresAuth) {
        retrySafe = true;
        router.push(loginHref);
        return;
      }
      if (!res.ok) {
        if (data?.orderId) setCreatedOrderId(data.orderId);
        retrySafe = data?.retrySafe === true;
        setError(data?.error || "Checkout could not be confirmed. A payment may already be in flight; do not transfer again. Check your Order Room or contact the Escrow Desk.");
        return;
      }
      if (!data?.orderId || !data?.checkoutRequestId) {
        setError("The checkout response is incomplete. A payment may be in flight; do not request another prompt. Check your Order Room.");
        return;
      }

      retrySafe = true;
      setCreatedOrderId(data.orderId);
      setCreatedOrderNumber(data.orderNumber || "");
      setCheckoutRequestId(data.checkoutRequestId);
      setActiveOrderState({
        id: data.orderId,
        order_number: data.orderNumber || "",
        total_amount: Number(data.totalAmount) || payablePrice,
        created_at: new Date().toISOString(),
        checkout_request_id: data.checkoutRequestId,
        hasPaymentAttempt: true,
        hasUnresolvedAttempt: true,
      });
      setCountdown(60);
      setStkStatus("polling");
    } catch {
      // A lost response does not prove the protected order or provider request
      // was never created. Keep this tab closed to new transfers until the
      // original attempt is checked in the Order Room.
      setError("We could not reach the checkout service, so the payment outcome is unknown. Do not transfer again; check your Order Room or contact the Escrow Desk.");
    } finally {
      setLoading(false);
      setCheckoutAttemptUncertain(!retrySafe);
    }
  };

  const handleLockManualOrder = async () => {
    setError("");
    persistDraft("manual");

    if (checkoutAttemptUncertain) {
      setError("An earlier checkout may already have shown Till instructions. Do not prepare another transfer; submit an existing receipt in its Order Room or contact the Escrow Desk.");
      return;
    }
    if (!currentUserId) {
      router.push(loginHref);
      return;
    }

    const fallbackPhone = isKenyanMpesaPhone ? normalizedPhone.digits : "";
    if (!fallbackPhone) {
      setPhoneTouched(true);
      setError("Enter your M-Pesa phone number below first so we can tie Till 1572931 receipts to your Order Room.");
      return;
    }

    setManualReserving(true);
    // A Manual Till intent is unresolved once issued, so success keeps the lock
    // (no second transfer). Only a definitive no-instruction failure re-enables.
    let retrySafe = false;
    try {
      const res = await fetch("/api/payments/direct-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: listing.id,
          phoneNumber: fallbackPhone,
          buyerName: resolvedBuyerName,
          offerId: activeOfferEffectiveId,
          paymentMode: "manual",
        }),
      });
      let data: any = null;
      try { data = await res.json(); } catch { data = null; }
      if (res.status === 401 || data?.requiresAuth) {
        retrySafe = true;
        router.push(loginHref);
        return;
      }
      if (!res.ok) {
        if (data?.orderId) setCreatedOrderId(data.orderId);
        retrySafe = data?.retrySafe === true;
        setError(data?.error || "Could not prepare a Manual Till payment attempt. Do not pay yet; contact the Escrow Desk if you already transferred.");
        return;
      }
      const confirmedAmount = Number(data?.totalAmount);
      if (!data?.manualMode || !data?.orderId || !Number.isFinite(confirmedAmount) ||
          confirmedAmount <= 0) {
        setError("Manual payment attempt or exact order amount could not be confirmed. Do not pay yet; check your Order Room.");
        return;
      }

      setCreatedOrderId(data.orderId);
      setCreatedOrderNumber(data.orderNumber || "");
      setActiveOrderState({
        id: data.orderId,
        order_number: data.orderNumber || "",
        total_amount: confirmedAmount,
        created_at: new Date().toISOString(),
        hasPaymentAttempt: true,
        hasUnresolvedAttempt: true,
      });
      setManualReadyAmount(confirmedAmount);
      setManualOrderReadyId(data.orderId);
    } catch {
      setError("We could not reach the checkout service, so the order outcome is unknown. Do not pay yet; check your Order Room or contact the Escrow Desk.");
    } finally {
      setManualReserving(false);
      setCheckoutAttemptUncertain(!retrySafe);
    }
  };

  const handleManualForceStatusCheck = async () => {
    if (!createdOrderId && !checkoutRequestId) return;
    setCheckingNow(true);
    setError("");
    try {
      const params = new URLSearchParams({ forceCheck: "true" });
      if (checkoutRequestId) params.set("checkoutRequestId", checkoutRequestId);
      if (createdOrderId) params.set("orderId", createdOrderId);
      const res = await fetch(`/api/payments/status?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Status check failed");
      const data = await res.json();
      if (data.status === "completed") {
        handlePaymentConfirmed(createdOrderId);
      } else if (data.status === "failed") {
        setStkStatus("failed");
        setError(`${data.resultDesc || "The original STK prompt was not confirmed."} If you did not enter your PIN you can try again; if you already transferred, do not pay again — submit your receipt or contact the Escrow Desk.`);
      } else {
        setError(
          "Provider still shows pending confirmation. If you just entered your M-Pesa PIN, wait 5 seconds and tap Check Status again—or enter your M-Pesa code below."
        );
      }
    } catch {
      setError("Could not verify payment status. A transfer may still be in flight; do not pay again. Check your original Order Room or contact the Escrow Desk.");
    } finally {
      setCheckingNow(false);
    }
  };

  const handleSubmitReceiptCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setReceiptResult(null);

    if (!currentUserId) {
      persistDraft("manual");
      router.push(loginHref);
      return;
    }

    const cleanReceipt = manualReceiptCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{10}$/.test(cleanReceipt)) {
      setError("Enter the 10-character Safaricom M-Pesa receipt code with letters and digits (e.g. UJI9EA6SM1).");
      return;
    }

    // Once the buyer presents a receipt, do not re-expose the transfer
    // instructions even if the statement lookup fails and they try again.
    setManualOrderReadyId("");
    // A receipt belongs to the original order; never create a fresh checkout
    // merely to attach a historical Till transfer. Existing pending orders
    // come from the authenticated server-side lookup, not buyer-supplied IDs.
    const orderIdToVerify = createdOrderId || activeOrderState?.id || "";
    setReceiptSubmitting(true);
    try {
      if (!orderIdToVerify) {
        throw new Error("No existing Order Room could be verified for this receipt. Do not prepare another payment; contact the Escrow Desk with your M-Pesa code.");
      }

      const verifyRes = await fetch("/api/payments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: orderIdToVerify,
          receiptNumber: cleanReceipt,
          ...(checkoutRequestId ? { checkoutRequestId } : {}),
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || "Could not register M-Pesa receipt code.");
      }

      if (verifyData.status === "completed") {
        setReceiptResult({
          status: "completed",
          receiptNumber: cleanReceipt,
          message: verifyData.message || "Payment verified upstream and locked in escrow.",
        });
        handlePaymentConfirmed(orderIdToVerify);
      } else {
        setReceiptResult({
          status: "pending_verification",
          receiptNumber: cleanReceipt,
          message:
            verifyData.message ||
            "Receipt logged to your Order Room and flagged for Till 1572931 verification.",
        });
      }
    } catch (err: any) {
      setError(err?.message || "Failed to verify M-Pesa code.");
    } finally {
      setReceiptSubmitting(false);
    }
  };

  const displayTitle = formatSmartListingTitle(listing);

  const whatsappSupportHref = `https://wa.me/254105472373?text=${encodeURIComponent(
    `Hello eFootballMarket Support, I need assistance checking out "${displayTitle}" (${
      createdOrderNumber ? `Order ${createdOrderNumber}, ` : ""
    }KES ${payablePrice.toLocaleString()}) via Till 1572931.`
  )}`;

  const handleAcceptCounterAndLock = async () => {
    if (!counterOfferPending) return;
    if (!currentUserId) {
      router.push(
        `/login?redirect=${encodeURIComponent(
          `/pay/${listing.id}?offerId=${encodeURIComponent(counterOfferPending.id)}`
        )}`
      );
      return;
    }
    setAcceptingCounter(true);
    setError("");
    try {
      const res = await fetch("/api/offers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offer_id: counterOfferPending.id,
          action: "buyer_accept_counter",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not lock counter-offer.");
      }
      setActiveOffer(data.offer);
      setCounterOfferPending(null);
    } catch (err: any) {
      setError(err?.message || "Failed to accept counter-offer.");
    } finally {
      setAcceptingCounter(false);
    }
  };

  if (offerId && offerLoadComplete && invalidOfferMessage) {
    return (
      <div className="w-full max-w-xl mx-auto rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-6 space-y-4">
        <div className="flex items-start gap-3 text-sx-amber-text">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm leading-relaxed">{invalidOfferMessage}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/listings/${listing.id}`} className="inline-flex text-sm font-bold text-sx-ink underline">
            Return to Listing
          </Link>
          <Link href={`/pay/${listing.id}`} className="inline-flex text-sm font-bold text-sx-green-text underline">
            Checkout at Standard Ask ({formatCurrency(listing.price, listing.currency)})
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-1">
          <Link
            href={`/listings/${listing.id}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-sx-muted hover:text-sx-ink transition-colors"
          >
            <span>&larr; Back to Squad Details</span>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight">
            Verified Escrow Checkout
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Till 1572931 &middot; KES 0 Fee</span>
          </span>
        </div>
      </div>

      {/* Inline Seller Counter-Offer Banner (keeps full squad summary & roadmap visible) */}
      {counterOfferPending && (
        <div className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <Tag className="w-4 h-4 text-sx-amber-text shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <strong className="font-bold text-sx-ink block">
                Seller Counter-Offer:{" "}
                {formatCurrency(Number(counterOfferPending.counter_price), listing.currency)}{" "}
                <span className="font-normal text-sx-muted">
                  (Ask: {formatCurrency(listing.price, listing.currency)})
                </span>
              </strong>
              <span className="text-sx-ink-soft">
                Lock this counter-offer in 1 tap before triggering M-Pesa Till 1572931 checkout.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={acceptingCounter}
              onClick={handleAcceptCounterAndLock}
            >
              {currentUserId
                ? `Accept KES ${Number(counterOfferPending.counter_price).toLocaleString()}`
                : "Sign In to Accept Counter"}
            </Button>
            <button
              type="button"
              onClick={() => setCounterOfferPending(null)}
              className="text-xs font-semibold text-sx-muted hover:text-sx-ink underline cursor-pointer px-1.5"
            >
              Pay full ask
            </button>
          </div>
        </div>
      )}

      {/* Active Hold Resume Banner (when buyer owns a live payment_pending reservation) */}
      {activeOrderState && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-sx-green-tint border border-sx-green-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <Clock className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5" />
            <div>
              <strong className="font-bold text-sx-ink block">
                Your Pending Checkout Order ({activeOrderState.order_number})
              </strong>
              <span className="text-sx-ink-soft">
                {activeOrderState.total_amount !== payablePrice
                  ? `The original order was prepared at ${formatCurrency(
                      activeOrderState.total_amount,
                      listing.currency
                    )}; the current quote is ${formatCurrency(
                      payablePrice,
                      listing.currency
                    )}. This price change does not make another transfer safe. Contact the Escrow Desk to reconcile the original order.`
                  : checkoutAttemptUncertain
                  ? "A payment attempt is recorded or its outcome is still unknown. Check the original Order Room; do not pay twice."
                  : "This order is reserved for you. Complete your payment below to lock escrow, or open the Order Room to check an existing attempt."}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {checkoutRequestId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={checkingNow}
                onClick={handleManualForceStatusCheck}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Status</span>
              </Button>
            )}
            <Link href={`/orders/${activeOrderState.id}`}>
              <Button variant="primary" size="sm">
                <span>Order Room</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Accepted Offer Auto-Applied Banner */}
      {isDiscounted && activeOffer && (
        <div className="p-3.5 rounded-xl bg-sx-green-tint border border-sx-green-border text-xs text-sx-green-text flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5">
            <Tag className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-bold">
                Accepted Offer Applied ({activeOffer.discount_percentage}% Off)
              </strong>
              <span>
                You pay KES {activeOffer.offered_price.toLocaleString()} instead of{" "}
                {formatCurrency(listing.price, listing.currency)}.
              </span>
            </div>
          </div>
          {!offerId && (
            <span className="px-2 py-0.5 rounded bg-sx-canvas border border-sx-green-border text-[10px] font-bold uppercase tracking-wider">
              Auto-Detected
            </span>
          )}
        </div>
      )}

      {/* Mobile Compact Squad Strip (visible < lg so Payment Terminal stays above the fold) */}
      <div className="lg:hidden rounded-xl bg-sx-canvas border border-sx-border p-3.5 flex items-center gap-3">
        <div className="relative w-16 h-12 rounded-lg bg-sx-stone border border-sx-border overflow-hidden shrink-0">
          {primaryImage ? (
            <Image
              src={primaryImage}
              alt={displayTitle}
              fill
              sizes="64px"
              unoptimized
              className="object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-sx-green-text">
              <ShieldCheck className="w-4 h-4" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-sx-ink line-clamp-1 font-display">{displayTitle}</p>
          <p className="text-[11px] text-sx-muted">
            {getPlatformLabel(listing.platform)} &middot; {listing.overall_team_strength} OVR &middot;{" "}
            {epicsTotal > 0 ? `${epicsTotal} Epics · ` : ""}
            @{sellerUsername}
          </p>
        </div>
        <div className="text-right shrink-0">
          <span className="block text-[10px] text-sx-muted uppercase font-bold">Total</span>
          <span className="text-base font-extrabold font-mono text-sx-green-text">
            {formatCurrency(payablePrice, listing.currency)}
          </span>
        </div>
      </div>

      {/* Main 2-Column Checkout Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (lg:col-span-7): Payment Terminal */}
        <div className="lg:col-span-7 space-y-4">
          {!currentUserId && (
            <div className="p-4 rounded-xl bg-sx-green-tint border border-sx-green-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-sx-ink">
                <Lock className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5" />
                <div>
                  <strong className="block font-bold">
                    Step 1: Sign In to Unlock Your Order Room
                  </strong>
                  <span className="text-sx-ink-soft">
                    Encrypted Konami ID credentials and your 24h inspection release button appear inside your account after payment.
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <Link href={loginHref}>
                  <Button variant="primary" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link href={registerHref}>
                  <Button variant="outline" size="sm">
                    Create Account
                  </Button>
                </Link>
              </div>
            </div>
          )}

          {stkStatus === "idle" || stkStatus === "failed" ? (
            <div className="rounded-2xl bg-sx-canvas border border-sx-border overflow-hidden shadow-panel">
              {/* Mode Tabs */}
              <div className="grid grid-cols-2 border-b border-sx-border bg-sx-stone p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("stk");
                    persistDraft("stk");
                  }}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    paymentMethod === "stk"
                      ? "bg-sx-canvas text-sx-ink shadow-sm border border-sx-border"
                      : "text-sx-muted hover:text-sx-ink"
                  }`}
                >
                  Instant STK Push
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("manual");
                    persistDraft("manual");
                  }}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    paymentMethod === "manual"
                      ? "bg-sx-canvas text-sx-ink shadow-sm border border-sx-border"
                      : "text-sx-muted hover:text-sx-ink"
                  }`}
                >
                  Manual Till
                </button>
              </div>

              {paymentMethod === "stk" ? (
                <form onSubmit={handleTriggerPayment} className="p-5 sm:p-6 space-y-4">
                  {checkoutAttemptUncertain && (
                    <div role="alert" className="p-3 rounded-lg bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text leading-relaxed">
                      An earlier checkout for this squad may still settle. Do not request a second STK prompt. Check your{" "}
                      {(createdOrderId || activeOrderState?.id) ? (
                        <Link href={`/orders/${createdOrderId || activeOrderState?.id}`} className="font-bold underline">original Order Room</Link>
                      ) : (
                        <Link href="/dashboard/buyer" className="font-bold underline">buyer dashboard</Link>
                      )}{" "}
                      or ask the Escrow Desk to reconcile any transfer.
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="checkout-mpesa-phone"
                      className="block text-xs font-semibold text-sx-ink mb-1.5"
                    >
                      Safaricom / M-Pesa Phone Number <span className="text-sx-red-text">*</span>
                    </label>
                    <input
                      id="checkout-mpesa-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="0712 345 678 or 0110 123 456"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      onBlur={() => setPhoneTouched(true)}
                      required
                      className="w-full h-12 px-4 rounded-lg bg-sx-stone border border-sx-border-strong focus:bg-sx-canvas focus:border-sx-ink text-sx-ink placeholder:text-sx-muted text-base font-mono focus:outline-none transition-colors"
                    />
                    <div className="mt-1.5 text-[11px]">
                      {showPhoneFeedback && phoneNumber.trim().length > 0 ? (
                        isKenyanMpesaPhone ? (
                          <span className="text-sx-green-text font-semibold inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            Ready for M-Pesa STK Push: {normalizedPhone.display}
                          </span>
                        ) : (
                          <span className="text-sx-amber-text">
                            Enter a 10-digit 07... or 01... Kenyan mobile number (or +254...)
                          </span>
                        )
                      ) : (
                        <span className="text-sx-muted">
                          An automatic PIN prompt for Buy Goods Till 1572931 will appear on this phone.
                        </span>
                      )}
                    </div>
                  </div>

                  {error && (
                    <div className="p-3.5 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(checkoutRequestId || createdOrderId) && (
                          <button
                            type="button"
                            onClick={handleManualForceStatusCheck}
                            disabled={checkingNow}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-sx-canvas border border-sx-border-strong text-sx-ink font-semibold hover:border-sx-ink transition-colors cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${checkingNow ? "animate-spin" : ""}`} />
                            <span>Check Status Now</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setError("");
                            setPaymentMethod("manual");
                            persistDraft("manual");
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-sx-canvas border border-sx-border-strong text-sx-ink font-semibold hover:border-sx-ink transition-colors cursor-pointer"
                        >
                          <span>Submit Existing Receipt / Ask Escrow Desk &rarr;</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="w-full h-12 text-sm sm:text-base font-bold rounded-lg"
                    disabled={loading || checkoutAttemptUncertain ||
                      (Boolean(offerId) && !offerLoadComplete)}
                    isLoading={loading}
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>
                      {checkoutAttemptUncertain
                        ? "Original Checkout: Reconcile Before Paying"
                        : currentUserId
                        ? `Pay ${formatCurrency(payablePrice, listing.currency)} via M-Pesa`
                        : `Sign In & Pay ${formatCurrency(payablePrice, listing.currency)}`}
                    </span>
                  </Button>
                </form>
              ) : (
                <div className="p-5 sm:p-6 space-y-4 text-xs">
                  <p className="text-sx-ink-soft leading-relaxed">
                    Paying from another phone? Prepare your order and durable payment attempt first. Only send the exact amount when the Till instructions appear below. If you already paid, submit your receipt instead of paying again.
                  </p>

                  {manualInstructionsReady && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-lg bg-sx-stone border border-sx-border flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-sx-muted block">
                          Buy Goods Till Number
                        </span>
                        <span className="text-lg font-extrabold font-mono text-sx-ink">1572931</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyValue("1572931", "till")}
                        className="px-3 py-1.5 rounded-md bg-sx-canvas border border-sx-border-strong text-sx-ink font-semibold hover:border-sx-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === "till" ? (
                          <Check className="w-3.5 h-3.5 text-sx-green-text" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === "till" ? "Copied" : "Copy"}</span>
                      </button>
                    </div>

                    <div className="p-3.5 rounded-lg bg-sx-stone border border-sx-border flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-sx-muted block">
                          Exact Amount (KES)
                        </span>
                        <span className="text-lg font-extrabold font-mono text-sx-green-text">
                          {manualReadyAmount?.toLocaleString()}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyValue(String(manualReadyAmount ?? ""), "amount")}
                        className="px-3 py-1.5 rounded-md bg-sx-canvas border border-sx-border-strong text-sx-ink font-semibold hover:border-sx-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedField === "amount" ? (
                          <Check className="w-3.5 h-3.5 text-sx-green-text" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === "amount" ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  </div>
                  )}

                  <div>
                    <label
                      htmlFor="manual-mpesa-phone"
                      className="block text-xs font-semibold text-sx-ink mb-1"
                    >
                      Your M-Pesa Phone Number
                    </label>
                    <input
                      id="manual-mpesa-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="0712 345 678"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      onBlur={() => setPhoneTouched(true)}
                      className="w-full h-11 px-3.5 rounded-lg bg-sx-stone border border-sx-border-strong focus:bg-sx-canvas focus:border-sx-ink text-sx-ink placeholder:text-sx-muted text-sm font-mono focus:outline-none transition-colors"
                    />
                  </div>

                  {checkoutAttemptUncertain && !manualInstructionsReady ? (
                    <div role="alert" className="p-3 rounded-lg bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text">
                      The original checkout may have started a transfer even if its response was lost. We will not issue another Till instruction. Find the original order in your buyer dashboard to submit any receipt, or ask the Escrow Desk to reconcile it. Do not pay again.
                    </div>
                  ) : !manualInstructionsReady ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      className="w-full"
                      isLoading={manualReserving}
                      onClick={handleLockManualOrder}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {currentUserId
                          ? "Step 1: Prepare Order & Payment Attempt"
                          : "Step 1: Sign In to Prepare Order"}
                      </span>
                    </Button>
                  ) : (
                    <div className="p-3 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Order <strong>{createdOrderNumber || `#${createdOrderId.slice(0, 8)}`}</strong> is ready. If you already transferred, do not pay again.
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <Link
                          href={`/orders/${createdOrderId}`}
                          className="font-bold underline shrink-0"
                        >
                          Open Order Room &rarr;
                        </Link>
                      </div>
                    </div>
                  )}

                  {(createdOrderId || activeOrderState?.id) ? (
                  <form onSubmit={handleSubmitReceiptCode} className="space-y-2.5 pt-1 border-t border-sx-border">
                    <label
                      htmlFor="manual-receipt-code"
                      className="block text-xs font-semibold text-sx-ink"
                    >
                      Already paid for this order? Submit your M-Pesa receipt for verification
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="manual-receipt-code"
                        type="text"
                        placeholder="e.g. UA82X9K1PQ"
                        value={manualReceiptCode}
                        onChange={(e) => setManualReceiptCode(e.target.value.toUpperCase())}
                        maxLength={10}
                        className="flex-1 h-11 px-3.5 rounded-lg bg-sx-stone border border-sx-border-strong focus:bg-sx-canvas focus:border-sx-ink text-sx-ink placeholder:text-sx-muted text-sm font-mono uppercase tracking-wider focus:outline-none"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        isLoading={receiptSubmitting}
                        className="shrink-0 h-11"
                      >
                        <Receipt className="w-4 h-4" />
                        <span>Submit Existing Receipt</span>
                      </Button>
                    </div>
                  </form>
                  ) : (
                    <p className="rounded-lg border border-sx-amber-border bg-sx-amber-tint p-3 text-sx-amber-text">
                      Already transferred but cannot find a pending Order Room? Do not create a new checkout for that receipt. Sign in and find the original order, or send your receipt to the Escrow Desk below for statement reconciliation.
                    </p>
                  )}

                  {error && (
                    <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {receiptResult && (
                    <div className="p-3.5 rounded-lg bg-sx-green-tint border border-sx-green-border text-xs space-y-2">
                      <p className="font-bold text-sx-ink">
                        Receipt <span className="font-mono">{receiptResult.receiptNumber}</span>{" "}
                        {receiptResult.status === "completed" ? "Confirmed" : "Submitted for Verification"}
                      </p>
                      <p className="text-sx-ink-soft leading-relaxed">{receiptResult.message}</p>
                      {(createdOrderId || activeOrderState?.id) && (
                        <Link
                          href={`/orders/${createdOrderId || activeOrderState?.id}`}
                          className="inline-flex items-center gap-1 font-bold text-sx-green-text underline"
                        >
                          <span>Go to Escrow Order Room</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  )}

                  <a
                    href={`https://wa.me/254105472373?text=${encodeURIComponent(
                      `Hello eFootballMarket Support, I need help reconciling an M-Pesa payment for "${displayTitle}" (${
                        createdOrderNumber ? `Order ${createdOrderNumber}, ` : ""
                      }ID: ${listing.id.slice(0, 8)}). My M-Pesa receipt code is: ${manualReceiptCode || ""}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-lg bg-sx-stone hover:bg-sx-subtle border border-sx-border-strong text-sx-ink font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 text-sx-green-text" />
                    <span>Also Send Receipt on WhatsApp (Fast Desk Check)</span>
                  </a>
                </div>
              )}

              {/* Help Footer Bar */}
              <div className="px-5 py-3 bg-sx-subtle border-t border-sx-border flex flex-wrap items-center justify-between gap-2 text-xs">
                <a
                  href={whatsappSupportHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-sx-green-text hover:underline"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5 inline" />
                  <span>Checkout Help</span>
                </a>
                <span className="text-[11px] text-sx-muted font-medium">
                  Provider-verified M-Pesa &middot; Escrow on confirmation
                </span>
              </div>
            </div>
          ) : (
            /* Live STK Push Polling State */
            <div className="p-6 sm:p-8 rounded-2xl bg-sx-canvas border border-sx-green-border space-y-5 text-center shadow-panel">
              {stkStatus === "confirmed" ? (
                <div className="space-y-4">
                  <div className="w-14 h-14 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-xl font-bold text-sx-ink font-display">
                      M-Pesa Escrow Funded
                    </h3>
                    <p className="text-xs text-sx-muted">
                      Secured in Safaricom Till 1572931. Opening your Escrow Order Room...
                    </p>
                  </div>
                  {createdOrderId && (
                    <Link href={`/orders/${createdOrderId}`}>
                      <Button variant="primary" size="lg" className="w-full mt-2">
                        <span>Open Order Room</span>
                        <ArrowRight className="w-4 h-4" />
                      </Button>
                    </Link>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="w-14 h-14 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text flex items-center justify-center mx-auto animate-pulse">
                    <Smartphone className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-sx-ink font-display">
                      Check Your Phone ({countdown}s)
                    </h3>
                    <p className="text-xs text-sx-muted">
                      STK prompt sent to{" "}
                      <strong className="text-sx-ink font-mono">{phoneNumber}</strong> for{" "}
                      <strong className="text-sx-green-text font-mono">
                        {formatCurrency(payablePrice, listing.currency)}
                      </strong>
                      {createdOrderNumber ? ` (${createdOrderNumber})` : ""}.
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-sx-stone border border-sx-border text-xs text-left space-y-1.5">
                    <div className="flex items-center gap-1.5 text-sx-ink font-bold">
                      <Clock className="w-3.5 h-3.5 text-sx-green-text" />
                      <span>Confirm on handset:</span>
                    </div>
                    <ol className="list-decimal pl-4 space-y-1 text-sx-ink-soft">
                      <li>Unlock your Safaricom phone screen.</li>
                      <li>
                        Confirm Buy Goods Till <strong>1572931</strong> and amount{" "}
                        <strong>KES {payablePrice.toLocaleString()}</strong>.
                      </li>
                      <li>Enter your M-Pesa PIN and press OK.</li>
                    </ol>
                  </div>

                  <div className="flex items-center justify-center gap-2 text-xs text-sx-muted">
                    <Loader2 className="w-4 h-4 animate-spin text-sx-green-text" />
                    <span>Waiting for M-Pesa callback...</span>
                  </div>

                  {error && (
                    <p className="text-xs text-sx-amber-text font-medium">{error}</p>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      isLoading={checkingNow}
                      onClick={handleManualForceStatusCheck}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>I Entered PIN — Check Status</span>
                    </Button>
                    {createdOrderId && (
                      <Link href={`/orders/${createdOrderId}`}>
                        <Button variant="ghost" size="sm">
                          <span>Open Order Room</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                    )}
                  </div>

                  <div className="pt-2 border-t border-sx-border flex flex-wrap items-center justify-center gap-4 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setStkStatus("idle");
                        setError("");
                        setPaymentMethod("manual");
                        persistDraft("manual");
                      }}
                      className="text-sx-green-text font-semibold hover:underline cursor-pointer"
                    >
                      Already paid? Submit M-Pesa receipt for reconciliation
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStkStatus("idle");
                        setError("");
                      }}
                      className="text-sx-muted hover:text-sx-ink underline cursor-pointer"
                    >
                      Change Number
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Crisp Single Protection & Publisher Policy Strip */}
          <div className="px-4 py-3 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-muted flex flex-wrap items-center justify-between gap-2 leading-relaxed">
            <span className="inline-flex items-start gap-1.5">
              <Lock className="w-3.5 h-3.5 text-sx-green-text shrink-0 mt-0.5" />
              <span>
                <strong className="text-sx-ink">24h Buyer Inspection:</strong> Payment through Till 1572931 is held by eFootballMarket during delivery and inspection. Open a dispute before release if the squad differs. Konami terms restrict account transfers.
              </span>
            </span>
            <DetailTabLink href="/dispute-policy">
              Refund &amp; Publisher Rules
            </DetailTabLink>
          </div>
        </div>

        {/* RIGHT COLUMN (lg:col-span-5): Sticky Squad Summary + Seller Trust + 4-Step Roadmap */}
        <section
          aria-label="Squad Order Summary & Escrow Roadmap"
          className="lg:col-span-5 space-y-4 lg:sticky lg:top-20"
        >
          {/* Squad & Fee Summary Card */}
          <div className="rounded-2xl bg-sx-canvas border border-sx-border p-4 sm:p-5 space-y-4 shadow-panel">
            <div className="flex items-center gap-3.5">
              <div className="relative w-20 h-16 rounded-xl bg-sx-stone border border-sx-border overflow-hidden shrink-0">
                {primaryImage ? (
                  <Image
                    src={primaryImage}
                    alt={displayTitle}
                    fill
                    sizes="80px"
                    unoptimized
                    className="object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-sx-green-text">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-sx-stone border border-sx-border text-[10px] font-bold uppercase text-sx-ink">
                    {getPlatformLabel(listing.platform)}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sx-green-tint text-sx-green-text text-[10px] font-mono font-bold">
                    {listing.overall_team_strength} OVR
                  </span>
                </div>
                <h2 className="text-sm sm:text-base font-bold text-sx-ink line-clamp-2 font-display leading-snug">
                  {displayTitle}
                </h2>
              </div>
            </div>

            {valueIndex && (
              <div className="px-3 py-2 rounded-lg bg-sx-stone border border-sx-border flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sx-ink">
                  <Award className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
                  <span className="font-mono font-bold">Value Index {valueIndex.score}/100</span>
                  <span className="text-sx-muted">&middot; {valueIndex.grade}</span>
                </span>
                {fairValueLabel && (
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      fairValueLabel.includes("Below Market")
                        ? "text-sx-green-text"
                        : fairValueLabel.includes("Above Market")
                        ? "text-sx-amber-text"
                        : "text-sx-muted"
                    }`}
                  >
                    {fairValueLabel}
                  </span>
                )}
              </div>
            )}

            {/* Key Verification Specs */}
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${
                  listing.konami_id_status === "unlinked"
                    ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                    : "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                }`}
              >
                <BadgeCheck className="w-3 h-3" />
                <span>{konamiInfo.label}</span>
              </span>
              {epicsTotal > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-sx-stone border border-sx-border font-mono font-semibold text-sx-ink">
                  {epicsTotal} Epics/BT
                </span>
              )}
              {listing.coin_balance > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-sx-stone border border-sx-border font-mono font-semibold text-sx-ink">
                  {listing.coin_balance.toLocaleString()} Coins
                </span>
              )}
              <span className="px-2 py-0.5 rounded-md bg-sx-stone border border-sx-border font-medium text-sx-muted">
                {getPlaystyleLabel(listing.primary_playstyle)}
              </span>
            </div>

            {/* Seller Row */}
            <div className="flex items-center justify-between gap-2 py-2.5 border-y border-sx-border text-xs">
              <div className="min-w-0">
                <span className="text-sx-muted">Seller: </span>
                <Link
                  href={sellerPath}
                  className="font-bold text-sx-ink hover:text-sx-green-text hover:underline"
                >
                  @{sellerUsername}
                </Link>
                <span className="ml-2 text-[11px] font-semibold text-sx-green-text">
                  {salesCount > 0 ? `· Proven (${salesCount} Escrow Sales)` : "· Escrow Protected"}
                </span>
              </div>
              <Link
                href={`/listings/${listing.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-sx-green-text hover:underline shrink-0 inline-flex items-center gap-1"
              >
                <span>Inspect</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>

            {/* Clear Fee Breakdown */}
            <div className="rounded-xl bg-sx-stone border border-sx-border p-3.5 space-y-2 text-xs">
              <div className="flex justify-between text-sx-muted">
                <span>Squad Ask Price</span>
                <span
                  className={
                    isDiscounted
                      ? "line-through text-sx-muted font-mono"
                      : "text-sx-ink font-semibold font-mono"
                  }
                >
                  {formatCurrency(listing.price, listing.currency)}
                </span>
              </div>

              {isDiscounted && activeOffer && (
                <div className="flex justify-between text-sx-green-text font-semibold">
                  <span>Accepted Offer Discount</span>
                  <span className="font-mono">
                    - {formatCurrency(Number(listing.price) - activeOffer.offered_price, listing.currency)}
                  </span>
                </div>
              )}

              <div className="flex justify-between text-sx-muted">
                <span>Buyer Escrow Fee (24h Inspection)</span>
                <span className="text-sx-green-text font-bold font-mono">KES 0 (Free)</span>
              </div>

              <div className="pt-2.5 border-t border-sx-border flex justify-between items-baseline">
                <span className="text-xs font-bold uppercase tracking-wider text-sx-ink">
                  Total You Pay
                </span>
                <span className="text-2xl font-extrabold text-sx-ink font-display font-mono">
                  {formatCurrency(payablePrice, listing.currency)}
                </span>
              </div>
              <p className="text-[11px] text-sx-muted pt-0.5">
                Your payment is held during delivery and the 24h inspection. Confirming releases the seller balance; an unresolved dispute pauses release. Approved M-Pesa refunds are arranged manually.
              </p>
            </div>
          </div>

          {/* 4-Step What Happens Next Card */}
          <div className="rounded-2xl bg-sx-canvas border border-sx-border p-4 sm:p-5 space-y-3">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-sx-muted">
              What Happens After You Pay
            </h3>
            <ol className="space-y-2.5 text-xs">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  <strong className="text-sx-ink font-semibold block">Escrow Locks Instantly</strong>
                  <span className="text-sx-muted">
                    Squad comes off public market immediately; private Order Room opens.
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-sx-stone border border-sx-border text-sx-ink font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  <strong className="text-sx-ink font-semibold block">12h Vault Handover SLA</strong>
                  <span className="text-sx-muted">
                    Seller encrypts the Konami ID &amp; password inside your Order Room.
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-sx-stone border border-sx-border text-sx-ink font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <div>
                  <strong className="text-sx-ink font-semibold block">24h In-Game Inspection</strong>
                  <span className="text-sx-muted">
                    Bind your personal Gmail, verify OVR/Epics/Coins, and confirm zero Google Play link.
                  </span>
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-sx-stone border border-sx-border text-sx-ink font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  4
                </span>
                <div>
                  <strong className="text-sx-ink font-semibold block">Confirm or Open Dispute</strong>
                  <span className="text-sx-muted">
                    Confirmation credits 80% of seller net proceeds; the rest stays held for 7 days. An upheld dispute may qualify for a manual refund.
                  </span>
                </div>
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
