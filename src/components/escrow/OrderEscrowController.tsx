"use client";

import { CredentialsDeliveryForm } from "@/components/escrow/CredentialsDeliveryForm";
import { CredentialsRevealModal } from "@/components/escrow/CredentialsRevealModal";
import { DisputeModal } from "@/components/escrow/DisputeModal";
import { RecallClaimModal } from "@/components/escrow/RecallClaimModal";
import { EscrowStatusStepper } from "@/components/escrow/EscrowStatusStepper";
import { EscrowReceiptModal } from "@/components/escrow/EscrowReceiptModal";
import { DisputeEvidenceLocker } from "@/components/escrow/DisputeEvidenceLocker";
import { KonamiTransferChecklistModal } from "@/components/escrow/KonamiTransferChecklistModal";
import { SellerRatingBox } from "@/components/escrow/SellerRatingBox";
import { EscrowLiveCountdown } from "@/components/escrow/EscrowLiveCountdown";
import { MpesaPaymentModal } from "@/components/payments/MpesaPaymentModal";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { EscrowState, Order, OrderStatus } from "@/types/database";
import {
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  KeyRound,
  Lock,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Repeat2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export interface OrderPaymentMeta {
  status: string | null;
  hasPaymentAttempt: boolean;
  mpesaReceiptRef: string | null;
  submittedReceipt: string | null;
  failedReason: string | null;
  completedAt: string | null;
}

export interface OrderDeliveryMeta {
  deliveredAt: string | null;
  buyerConfirmedAt: string | null;
  hasBackupCodes: boolean;
  hasInstructions: boolean;
}

export interface OrderRecallClaimMeta {
  id: string;
  status: string;
  konamiNoticeReference: string | null;
  createdAt: string;
}

export interface OrderEscrowControllerProps {
  order: Order;
  currentUserId: string;
  isAdminOnly?: boolean;
  viewerPhone?: string;
  paymentMeta?: OrderPaymentMeta | null;
  deliveryMeta?: OrderDeliveryMeta | null;
  recallClaim?: OrderRecallClaimMeta | null;
}

function orderStateFingerprint(value: Order): string {
  const escrow = value.escrow;
  return [value.status, escrow?.escrow_state, escrow?.delivered_at,
    escrow?.inspection_deadline, escrow?.recall_deadline,
    escrow?.swap_buyer_delivered_at, escrow?.swap_seller_confirmed_at,
    escrow?.swap_buyer_confirmed_at].join("|");
}

export function OrderEscrowController({
  order,
  currentUserId,
  isAdminOnly = false,
  viewerPhone = "",
  paymentMeta = null,
  deliveryMeta = null,
  recallClaim = null,
}: OrderEscrowControllerProps) {
  const router = useRouter();
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentModalMode, setPaymentModalMode] = useState<"stk" | "manual">("stk");
  const [isRevealModalOpen, setIsRevealModalOpen] = useState(false);
  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
  const [isRecallModalOpen, setIsRecallModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [showUpdateDelivery, setShowUpdateDelivery] = useState(false);

  const isBuyer = currentUserId === order.buyer_id;
  const isSeller = currentUserId === order.seller_id;
  const isParty = isBuyer || isSeller;
  const isSwapOrder = order.order_type === "swap";
  // A purchase order may still be completed from its checkout page unless its
  // history needs Desk reconciliation or a receipt claim is already recorded.
  // The checkout server re-verifies payment safety on every attempt, so this
  // link only resumes the ORIGINAL order; it never starts a competing payment.
  const paymentNeedsReconciliation =
    paymentMeta?.status === "reconciliation_required" ||
    paymentMeta?.status === "history_unavailable" ||
    Boolean(paymentMeta?.submittedReceipt);
  const canCompletePayment = isBuyer && !isSwapOrder && !paymentNeedsReconciliation;
  const sellerDelivered = Boolean(
    order.escrow?.delivered_at || deliveryMeta?.deliveredAt
  );
  const buyerDelivered = Boolean(order.escrow?.swap_buyer_delivered_at);

  const [checkingPayment, setCheckingPayment] = useState(false);
  const [paymentCheckMessage, setPaymentCheckMessage] = useState<string | null>(
    null
  );

  const [currentStatus, setCurrentStatus] = useState<OrderStatus | string>(
    order.status
  );
  const [currentEscrowState, setCurrentEscrowState] = useState<EscrowState>(
    (order.escrow?.escrow_state || "pending") as EscrowState
  );
  const observedStateRef = useRef(orderStateFingerprint(order));

  const [stepLogin, setStepLogin] = useState(false);
  const [stepPassword, setStepPassword] = useState(false);
  const [stepEmail, setStepEmail] = useState(false);
  const [step2FA, setStep2FA] = useState(false);
  const [stepUnlink, setStepUnlink] = useState(false);
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [releasingFunds, setReleasingFunds] = useState(false);
  const [releaseError, setReleaseError] = useState("");

  useEffect(() => {
    setCurrentStatus(order.status);
  }, [order.status]);

  useEffect(() => {
    if (order.escrow?.escrow_state) {
      setCurrentEscrowState(order.escrow.escrow_state as EscrowState);
    }
    observedStateRef.current = orderStateFingerprint(order);
  }, [order]);

  // Orders, escrow accounts and credential deliveries are not in the live
  // Realtime publication. Poll only while visible so the other party's
  // delivery, confirmation or dispute still reaches this Order Room.
  useEffect(() => {
    if (!isParty) return;
    let cancelled = false;
    let inFlight = false;
    const syncOrder = async () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json();
        const latest = body?.order as Order | undefined;
        if (cancelled || latest?.id !== order.id) return;
        const fingerprint = orderStateFingerprint(latest);
        if (fingerprint !== observedStateRef.current) {
          observedStateRef.current = fingerprint;
          setCurrentStatus(latest.status);
          if (latest.escrow?.escrow_state) setCurrentEscrowState(latest.escrow.escrow_state);
          router.refresh();
        }
      } catch {
        // The manual refresh control remains available when private reads fail.
      } finally {
        inFlight = false;
      }
    };
    const interval = setInterval(syncOrder, 15_000);
    document.addEventListener("visibilitychange", syncOrder);
    window.addEventListener("focus", syncOrder);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", syncOrder);
      window.removeEventListener("focus", syncOrder);
    };
  }, [order.id, isParty, router]);

  // Gentle 5s background status check for active order parties while payment_pending
  // (fast 1.5s polling runs inside MpesaPaymentModal while STK prompt is active)
  useEffect(() => {
    if (currentStatus !== "payment_pending" || !isParty || isPaymentModalOpen) {
      return;
    }

    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payments/status?orderId=${encodeURIComponent(order.id)}&_t=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              Pragma: "no-cache",
              "Cache-Control": "no-cache, no-store, must-revalidate",
            },
          }
        );
        if (res.ok) {
          const data = await res.json();
          if (data.status === "completed") {
            clearInterval(interval);
            setCurrentStatus("escrow_locked");
            setCurrentEscrowState("waiting_for_seller");
            router.refresh();
          }
        }
      } catch {
        // non-blocking fallback
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [order.id, currentStatus, isParty, isPaymentModalOpen, router]);

  const refreshPage = () => {
    router.refresh();
  };

  const handleForceCheckPayment = async () => {
    setCheckingPayment(true);
    setPaymentCheckMessage(null);
    try {
      const res = await fetch(
        `/api/payments/status?orderId=${encodeURIComponent(order.id)}&forceCheck=true&_t=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const failure = await res.json().catch(() => ({}));
        throw new Error(failure.error || "Payment verification is temporarily unavailable. Do not pay again; contact the Escrow Desk.");
      }
      const data = await res.json();
      if (data.status === "completed") {
        setCurrentStatus("escrow_locked");
        setCurrentEscrowState("waiting_for_seller");
        refreshPage();
        return;
      }
      if (data.status !== "pending") {
        throw new Error("Payment status could not be interpreted. Do not pay again; contact the Escrow Desk.");
      }
      setPaymentCheckMessage(
        data.resultDesc ||
          "No confirmed settlement is available yet. This does not prove a transfer did not occur. Do not pay again; ask the Escrow Desk to reconcile your receipt."
      );
    } catch (error) {
      setPaymentCheckMessage(error instanceof Error ? error.message :
        "Could not query payment status. Do not pay again; contact the Escrow Desk.");
    } finally {
      setCheckingPayment(false);
    }
  };

  const handleConfirmAndRelease = async () => {
    if (!stepLogin || !stepPassword || !stepEmail || !step2FA || !stepUnlink) {
      setReleaseError(
        "Please verify all 5 security transfer checkpoints (Login, Password, Email, 2FA, & Unlinking) before confirming handover."
      );
      return;
    }

    setReleasingFunds(true);
    setReleaseError("");
    try {
      const res = await fetch("/api/escrow/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to release escrow funds");
      refreshPage();
    } catch (err: any) {
      setReleaseError(err.message);
    } finally {
      setReleasingFunds(false);
    }
  };

  const openPaymentModal = (mode: "stk" | "manual") => {
    setPaymentModalMode(mode);
    setIsPaymentModalOpen(true);
  };

  // Computed deadline timestamps for real SLA visibility
  const escrowLockedAt =
    paymentMeta?.completedAt || order.escrow?.created_at || order.created_at;
  const sellerDeliverySlaIso = new Date(
    new Date(escrowLockedAt).getTime() + 12 * 60 * 60 * 1000
  ).toISOString();

  const deliveredBaseIso =
    order.escrow?.delivered_at || deliveryMeta?.deliveredAt || order.updated_at;
  const inspectionDeadlineIso =
    order.escrow?.inspection_deadline ||
    new Date(new Date(deliveredBaseIso).getTime() + 24 * 60 * 60 * 1000).toISOString();

  const recallDeadlineIso = order.escrow?.recall_deadline || null;

  const initialReleasedAmount = Number(
    order.escrow?.initial_release_amount ??
      Math.round(Number(order.seller_net_amount || 0) * 0.8)
  );
  const heldRecallAmount = Number(
    order.escrow?.held_amount ??
      Math.max(0, Number(order.seller_net_amount || 0) - initialReleasedAmount)
  );

  const isClosedTerminal =
    currentStatus === "cancelled" || currentStatus === "refunded";
  const isDeliveryInspectionPhase =
    currentStatus === "seller_delivered" || currentStatus === "buyer_reviewing";

  return (
    <div className="space-y-6">
      {isAdminOnly && (
        <div className="px-4 py-2.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text font-semibold flex items-center justify-between gap-2">
          <span>
            Admin Moderation View — Inspecting order #{order.order_number} in read-safe mode.
          </span>
          <Link href="/admin" className="underline font-bold shrink-0">
            Admin Console &rarr;
          </Link>
        </div>
      )}

      {/* 2-Sided Swap Escrow Room Overview Banner */}
      {isSwapOrder && (
        <div className="rounded-2xl bg-sx-green-tint border border-sx-green-border p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-sx-canvas border border-sx-green-border flex items-center justify-center text-sx-green-text">
                <Repeat2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-sx-ink font-display">
                  2-Sided Swap Escrow Room
                </h2>
                <p className="text-[11px] text-sx-muted">
                  Swap deliveries, confirmations and top-ups are paused. Existing records remain available for Escrow Desk review.
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-sx-canvas border border-sx-green-border text-[11px] font-bold text-sx-green-text">
              Operator reconciliation required
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                Seller&apos;s Squad
              </span>
              <span className="font-bold text-sx-ink line-clamp-1 mt-0.5 block">
                {order.listing?.title || "Primary Squad"}
              </span>
              <span
                className={`text-[11px] font-semibold mt-1 block ${
                  sellerDelivered ? "text-sx-green-text" : "text-sx-amber-text"
                }`}
              >
                {sellerDelivered
                  ? "✓ Credentials Encrypted"
                  : "Waiting Seller Delivery"}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                Buyer&apos;s Trade-In Squad
              </span>
              <span className="font-bold text-sx-ink line-clamp-1 mt-0.5 block">
                {order.swap_buyer_listing?.title ||
                  order.swap_summary ||
                  "Trade-In Konami Squad"}
              </span>
              <span
                className={`text-[11px] font-semibold mt-1 block ${
                  buyerDelivered ? "text-sx-green-text" : "text-sx-amber-text"
                }`}
              >
                {buyerDelivered
                  ? "✓ Trade-In Encrypted"
                  : "Waiting Buyer Delivery"}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                Proposed M-Pesa Top-Up
              </span>
              <span className="font-mono font-extrabold text-sx-green-text text-sm mt-0.5 block">
                {formatCurrency(order.total_amount, order.currency)}
              </span>
              <span className="text-[11px] text-sx-muted mt-1 block">
                Do not pay again; top-up settlement is paused
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Escrow Progress Stepper */}
      <div className="bg-sx-canvas border border-sx-border rounded-2xl p-4 sm:p-6 shadow-panel space-y-4 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-xs uppercase font-bold text-sx-muted tracking-wider">
            Transaction Lifecycle &amp; Escrow State
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsChecklistModalOpen(true)}
              className="text-xs text-sx-green-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-green-tint hover:bg-sx-stone border border-sx-green-border px-2.5 py-1.5 rounded-xl shadow-sm"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
              <span>Handover Guide &amp; Rules</span>
            </button>
            {currentStatus !== "payment_pending" && !isClosedTerminal && (
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(true)}
                className="text-xs text-sx-amber-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-stone hover:bg-sx-elevated border border-sx-border px-2.5 py-1.5 rounded-xl"
              >
                <FileText className="w-3.5 h-3.5 text-sx-amber-text shrink-0" />
                <span>Order Record</span>
              </button>
            )}
            {currentStatus === "recall_window" && isBuyer && (
              <button
                type="button"
                onClick={() => setIsRecallModalOpen(true)}
                className="text-xs text-sx-red-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-red-tint hover:bg-sx-stone border border-sx-red-border px-2.5 py-1.5 rounded-xl shadow-sm"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-sx-red-text shrink-0" />
                <span>Account Recovered?</span>
              </button>
            )}
            {currentStatus !== "payment_pending" &&
              !isClosedTerminal &&
              currentStatus !== "disputed" &&
              currentStatus !== "recall_window" && (
                <button
                  type="button"
                  onClick={() => setIsDisputeModalOpen(true)}
                  className="text-xs text-sx-red-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-red-tint hover:bg-sx-stone border border-sx-red-border px-2.5 py-1.5 rounded-xl shadow-sm"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-sx-red-text shrink-0" />
                  <span>
                    {currentStatus === "completed"
                      ? "Post-Release Dispute"
                      : "Raise Dispute"}
                  </span>
                </button>
              )}
          </div>
        </div>
        <EscrowStatusStepper state={currentEscrowState} />
      </div>

      {/* Stage 1: Payment Pending (STK Push, Manual Till 1572931 & Unpaid Release Hold) */}
      {currentStatus === "payment_pending" && (
        <div className="bg-sx-canvas border border-sx-amber-border rounded-2xl p-5 sm:p-6 shadow-panel space-y-4 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-sx-border">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-sx-ink font-display">
                    {isSwapOrder
                      ? "Swap Top-Up Paused"
                      : canCompletePayment
                      ? "Complete Your Payment"
                      : "Payment Awaiting Reconciliation"}
                  </h3>
                  <span className="text-[10px] font-bold text-sx-amber-text bg-sx-amber-tint px-2 py-0.5 rounded-full border border-sx-amber-border">
                    {isSwapOrder ? "Do Not Send Payment" : "Safaricom Till 1572931"}
                  </span>
                </div>
                <p className="text-xs text-sx-ink-soft mt-0.5">
                  {isSwapOrder
                    ? "Swap top-ups are paused pending dual-listing settlement review. Do not send a new payment; contact the Escrow Desk if you already paid."
                    : canCompletePayment
                    ? "You have not paid yet. Complete this order from its checkout page to lock escrow. If you already sent a Till or STK transfer, do not pay again — check its status or submit the original receipt below."
                    : "Do not send another payment for this order. A prior Till or STK transfer may still settle without a submitted receipt; check its status or contact the Escrow Desk."}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-[11px] text-sx-muted block font-medium">
                {isSwapOrder
                  ? "Quoted Top-Up (Not Payable Now)"
                  : canCompletePayment
                  ? "Order Total"
                  : "Original Order Total · Do Not Resend"}
              </span>
              <span className="text-2xl font-black text-sx-green-text font-mono tracking-tight">
                {formatCurrency(order.total_amount, order.currency)}
              </span>
            </div>
          </div>

          {(paymentMeta?.status === "history_unavailable" ||
            paymentMeta?.status === "reconciliation_required") && (
            <div role="alert" className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text leading-relaxed">
              {paymentMeta.status === "history_unavailable"
                ? "We cannot verify this order's complete payment history right now. No saved attempt shown here would prove that no Till transfer occurred. Do not pay again; contact the Escrow Desk."
                : "More than one payment attempt may still settle for this order. Automatic payment and listing decisions are paused until the Escrow Desk checks every provider request and Till statement. Do not pay again."}
            </div>
          )}

          {paymentMeta?.submittedReceipt && (isBuyer || isAdminOnly) && (
            <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-sx-amber-text">
                  Till 1572931 Receipt Claim Recorded:{" "}
                  <span className="font-mono text-sx-ink">
                    {paymentMeta.submittedReceipt}
                  </span>
                </p>
                <p className="text-[11px] text-sx-ink-soft leading-relaxed">
                  Your code is queued for statement reconciliation. It is not payment proof; escrow locks only after the original transfer and complete order history are safely verified.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isLoading={checkingPayment}
                onClick={handleForceCheckPayment}
                className="shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Status</span>
              </Button>
            </div>
          )}

          {paymentMeta?.status === "failed" &&
            paymentMeta?.failedReason &&
            isBuyer && (
              <div className="p-3 rounded-xl bg-sx-red-tint border border-sx-red-border text-xs text-sx-red-text">
                <strong>Last STK Attempt Notice:</strong>{" "}
                {paymentMeta.failedReason}
              </div>
            )}

          {paymentCheckMessage && (
            <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink-soft">
              {paymentCheckMessage}
            </div>
          )}

          {isBuyer ? (
            <div className="space-y-4">
              {!isSwapOrder && <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">
                    {canCompletePayment
                      ? "Complete this order from its checkout page; do not send a second Till or STK transfer"
                      : "Check the original payment attempt; do not start another STK or Till transfer"}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">
                    If you already transferred, submit the original M-Pesa receipt for reconciliation
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">
                    Escrow locks only after provider-confirmed, non-conflicting settlement
                  </span>
                </div>
              </div>}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {canCompletePayment && (
                  <Link href={`/pay/${order.listing_id}`} className="w-full sm:w-auto">
                    <Button
                      variant="primary"
                      size="md"
                      className="w-full sm:w-auto font-bold cursor-pointer"
                    >
                      <Smartphone className="w-4 h-4 mr-2" />
                      Complete Payment
                    </Button>
                  </Link>
                )}
                {!isSwapOrder && (
                  <Button
                    variant="gold"
                    size="md"
                    onClick={handleForceCheckPayment}
                    isLoading={checkingPayment}
                    className="w-full sm:w-auto font-bold cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Check Original Payment Status
                  </Button>
                )}
                {!isSwapOrder && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => openPaymentModal("manual")}
                    className="w-full sm:w-auto font-bold cursor-pointer"
                  >
                    <FileText className="w-4 h-4 mr-1.5" />
                    Log an Existing Receipt
                  </Button>
                )}
                <Link href="/contact"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border text-xs font-semibold text-sx-ink transition-colors">
                  <span>Escrow Desk</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              <p className="text-[11px] text-sx-amber-text">
                Need to change or cancel this order? Contact the Escrow Desk with your order number and any M-Pesa receipt. A Till transfer may exist before a receipt is submitted; holds cannot be released automatically.
              </p>

              <p className="text-[11px] text-sx-muted flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
                <span>
                  Refunds depend on evidence review; approved M-Pesa transfers are arranged manually.
                </span>
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink-soft flex items-center gap-3">
              <Clock className="w-4 h-4 text-sx-amber-text shrink-0" />
              <span>
                Awaiting buyer M-Pesa settlement into Safaricom Till 1572931.{" "}
                <strong>Do NOT share account credentials</strong> until escrow confirmation illuminates.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Existing funded swap records stay visible, but the vault is read-only
          until both listings and the top-up can be reconciled together. */}
      {isSwapOrder &&
        (currentStatus === "escrow_locked" || isDeliveryInspectionPhase) && (
          <div className="bg-sx-canvas border border-sx-amber-border rounded-2xl p-5 sm:p-6 space-y-3 shadow-panel">
            <h3 className="text-base font-bold text-sx-ink font-display">
              Swap Delivery &amp; Confirmation Paused
            </h3>
            <p className="text-xs text-sx-ink-soft leading-relaxed">
              Do not submit, reveal or transfer additional Konami credentials, and do not send a new top-up. A legacy swap room cannot prove both listing transfers and the cash settlement in one atomic transaction. Previously recorded vault data stays available to the Escrow Desk for reconciliation.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link href="/contact" className="text-xs font-bold text-sx-green-text underline">
                Contact the Escrow Desk
              </Link>
              {isParty && (
                <Button variant="danger" size="sm" onClick={() => setIsDisputeModalOpen(true)}>
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  <span>Dispute Swap</span>
                </Button>
              )}
            </div>
          </div>
        )}

      {/* Stage 2: Escrow Locked (Non-Swap — Seller Delivery vs Buyer Wait) */}
      {!isSwapOrder && currentStatus === "escrow_locked" && (
        <div className="space-y-4">
          <EscrowLiveCountdown
            targetIso={sellerDeliverySlaIso}
            label="12h Seller Delivery SLA"
            expiredLabel="12h Delivery SLA Exceeded — Buyer Eligible to Dispute"
            tone="amber"
          />

          {isSeller ? (
            <CredentialsDeliveryForm
              orderId={order.id}
              onDelivered={refreshPage}
            />
          ) : (
            <div className="bg-sx-canvas border border-sx-border rounded-2xl p-6 space-y-4 shadow-panel">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sx-info-tint border border-sx-info-border flex items-center justify-center text-sx-info-text shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-sx-ink">
                    Payment Secured in Escrow — Awaiting Vault Delivery
                  </h3>
                  <p className="text-xs text-sx-muted">
                    Safaricom Till 1572931 custody active. Seller cannot withdraw funds until encrypted credentials are delivered and verified.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink-soft space-y-2 leading-relaxed">
                <span className="font-bold text-sx-ink block">
                  How Credential Handover Works:
                </span>
                <p>
                  The seller must submit opening Konami ID credentials into the{" "}
                  <strong>AES-256 Encrypted Vault</strong>. As soon as they submit, this page unlocks the{" "}
                  <strong>Reveal Credentials</strong> vault, starts your{" "}
                  <strong>24-hour inspection timer</strong>, and activates your payout confirmation controls.
                </p>
                <p className="text-[11px] text-sx-muted">
                  If the seller tries to share details only in chat, remind them to tap{" "}
                  <em>Encrypt &amp; Deliver to Buyer</em> in their Escrow Room so your inspection warranty is logged.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Link href={`/orders/${order.id}/chat`}>
                  <Button variant="primary" size="sm">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Open Order Chat (Ping Seller)</span>
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsChecklistModalOpen(true)}
                >
                  <ShieldCheck className="w-3.5 h-3.5 mr-1.5 text-sx-green-text" />
                  <span>Preview 6-Step Handover Guide</span>
                </Button>
                {isBuyer && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => setIsDisputeModalOpen(true)}
                  >
                    <ShieldAlert className="w-3.5 h-3.5 mr-1.5" />
                    <span>Report Delay / Dispute</span>
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage 3: Seller Delivered / Buyer Reviewing (24h Inspection & Handover) */}
      {!isSwapOrder && isDeliveryInspectionPhase && (
        <div className="bg-sx-canvas border border-sx-border rounded-2xl p-6 space-y-5 shadow-panel">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-sx-ink">
                  {isBuyer
                    ? "Account Handover in Progress (2-Way Code Transfer)"
                    : "Credentials Delivered — Buyer Inspection Active"}
                </h3>
                <p className="text-xs text-sx-muted">
                  24-Hour Security &amp; Binding Window Active
                  {deliveryMeta?.hasBackupCodes
                    ? " · Backup codes attached"
                    : ""}
                </p>
              </div>
            </div>
          </div>

          <EscrowLiveCountdown
            targetIso={inspectionDeadlineIso}
            label="24h Buyer Inspection Window"
            expiredLabel="24h Inspection Elapsed — Payout Deferred for Review"
            tone="info"
          />

          {isBuyer || isAdminOnly ? (
            <div className="space-y-4 pt-1">
              <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-ink-soft space-y-1.5">
                <span className="font-bold text-sx-amber-text block">
                  Two-Way Verification in Progress:
                </span>
                <p>
                  Konami ID security requires login OTP codes and email change confirmations. View opening credentials below, log into eFootball, and use the{" "}
                  <strong>Order Chat</strong> to get 6-digit codes from the seller so you can change{" "}
                  <strong>both the password and registered email address</strong>.
                </p>
              </div>

              {/* Step 1: Opening Credentials */}
              <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">
                      1
                    </span>
                    Opening Credentials Vault
                  </h4>
                  <p className="text-xs text-sx-muted mt-0.5">
                    Konami ID email &amp; temporary opening login details
                    {deliveryMeta?.hasInstructions
                      ? " (includes seller instructions)"
                      : ""}
                    .
                  </p>
                </div>
                <Button
                  variant="gold"
                  size="sm"
                  onClick={() => setIsRevealModalOpen(true)}
                >
                  <KeyRound className="w-4 h-4 mr-1.5" />
                  View Opening Credentials
                </Button>
              </div>

              {/* Step 2: Live Chat for Codes */}
              <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">
                      2
                    </span>
                    Request 2FA / OTP in Dedicated Chat
                  </h4>
                  <p className="text-xs text-sx-muted mt-0.5">
                    Open the full-page chat to ask the seller for the Konami 6-digit verification code.
                  </p>
                </div>
                <Link href={`/orders/${order.id}/chat`} className="shrink-0">
                  <Button variant="primary" size="sm">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Open Chat Page</span>
                  </Button>
                </Link>
              </div>

              {/* Step 3: Konami ID Security Transfer Checklist (5-Point Protocol) */}
              {isBuyer && (
                <>
                  <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">
                          3
                        </span>
                        Konami ID Handover Safety Checklist
                      </h4>
                      <button
                        type="button"
                        onClick={() => setIsChecklistModalOpen(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-green-text underline underline-offset-2"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>View Visual Handover Guide</span>
                      </button>
                    </div>

                    <p className="text-xs text-sx-muted">
                      Complete all 5 security checkpoints below. Confirming releases 80% immediately and keeps 20% in a 7-day recall hold for your protection:
                    </p>

                    <div className="space-y-2.5 pt-1 text-xs">
                      <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                        <input
                          type="checkbox"
                          checked={stepLogin}
                          onChange={(e) => setStepLogin(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-sx-border accent-sx-green"
                        />
                        <span>
                          <strong>1. Account Inspection:</strong> Logged in and verified all squad players, OVR, Epics, and Coin balances match the listing.
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                        <input
                          type="checkbox"
                          checked={stepEmail}
                          onChange={(e) => setStepEmail(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-sx-border accent-sx-green"
                        />
                        <span>
                          <strong>2. Primary Email Binding:</strong> Changed registered email at <em>my.konami.net</em> to my own personal email and confirmed OTP code.
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                        <input
                          type="checkbox"
                          checked={stepPassword}
                          onChange={(e) => setStepPassword(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-sx-border accent-sx-green"
                        />
                        <span>
                          <strong>3. Password &amp; Security:</strong> Updated Konami ID password and security question to new private combinations.
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                        <input
                          type="checkbox"
                          checked={step2FA}
                          onChange={(e) => setStep2FA(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-sx-border accent-sx-green"
                        />
                        <span>
                          <strong>4. Two-Step Verification (2FA):</strong> Enabled Konami 2-Step OTP on my own handset to block previous owner access.
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                        <input
                          type="checkbox"
                          checked={stepUnlink}
                          onChange={(e) => setStepUnlink(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-sx-border accent-sx-green"
                        />
                        <span className="text-sx-red-text">
                          <strong>5. Verified ZERO Google-Play Link (&quot;Googling&quot;):</strong> Checked in-game <em>Extras &rarr; Support &rarr; Link Data</em> and confirmed Google Play Games says <strong>&quot;Not Linked&quot;</strong>. (If linked, STOP &amp; Dispute).
                        </span>
                      </label>
                    </div>

                    <div className="pt-2 flex items-center justify-between text-[11px] text-sx-muted border-t border-sx-border">
                      <span>
                        Completed:{" "}
                        <strong>
                          {[
                            stepLogin,
                            stepEmail,
                            stepPassword,
                            step2FA,
                            stepUnlink,
                          ].filter(Boolean).length}{" "}
                          / 5
                        </strong>
                      </span>
                      <a
                        href="https://my.konami.net"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sx-amber-text font-semibold hover:underline"
                      >
                        Open official my.konami.net ↗
                      </a>
                    </div>
                  </div>

                  {releaseError && (
                    <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{releaseError}</span>
                    </div>
                  )}

                  {/* Step 4: Final Handover Release */}
                  <div className="pt-1 flex flex-col sm:flex-row items-center gap-3">
                    <Button
                      variant="gold"
                      size="lg"
                      className="w-full sm:flex-1 font-bold"
                      onClick={handleConfirmAndRelease}
                      isLoading={releasingFunds}
                      disabled={
                        !stepLogin ||
                        !stepPassword ||
                        !stepEmail ||
                        !step2FA ||
                        !stepUnlink
                      }
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Confirm &amp; Release Payout</span>
                    </Button>

                    <Button
                      variant="danger"
                      size="md"
                      className="w-full sm:w-auto"
                      onClick={() => setIsDisputeModalOpen(true)}
                    >
                      <ShieldAlert className="w-4 h-4 mr-2" />
                      Report Problem / Dispute
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4 pt-1">
              <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-ink-soft space-y-2">
                <span className="font-bold text-sx-amber-text block text-sm">
                  Action Needed in Order Chat:
                </span>
                <p>
                  The buyer is currently attempting login and updating the Konami account. Open the dedicated{" "}
                  <strong>Order Chat Page</strong> to send the{" "}
                  <strong>6-digit OTP codes</strong> when prompted.
                </p>
                <p className="text-[11px] text-sx-muted">
                  Once the buyer confirms and the vault and dispute checks pass, 80% of your net payout credits to your Seller Balance. The remaining 20% stays held through the 7-day recall window and is released once the Escrow Desk completes the release checks.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link href={`/orders/${order.id}/chat`}>
                  <Button variant="primary" size="sm">
                    <MessageSquare className="w-4 h-4" />
                    <span>Open Full-Page Chat</span>
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsRevealModalOpen(true)}
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  View Delivered Opening Credentials
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowUpdateDelivery((v) => !v)}
                >
                  <Edit3 className="w-4 h-4 mr-1.5" />
                  <span>
                    {showUpdateDelivery
                      ? "Hide Update Form"
                      : "Update / Re-Encrypt Credentials"}
                  </span>
                </Button>
              </div>

              {showUpdateDelivery && (
                <div className="pt-2">
                  <CredentialsDeliveryForm
                    orderId={order.id}
                    heading="Update Encrypted Account Credentials"
                    onDelivered={() => {
                      setShowUpdateDelivery(false);
                      refreshPage();
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Stage 4: 7-Day Recall Protection Window (80% Released, 20% Held) */}
      {currentStatus === "recall_window" && (
        <div className="bg-sx-canvas border border-sx-info-border rounded-2xl p-6 space-y-5 shadow-panel">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sx-info-tint border border-sx-info-border flex items-center justify-center text-sx-info-text shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-sx-ink">
                  7-Day Account-Recovery Protection Window
                </h3>
                <p className="text-xs text-sx-muted">
                  Handover confirmed · 80% released to seller, 20% held in escrow protection
                </p>
              </div>
            </div>
          </div>

          {recallDeadlineIso && (
            <EscrowLiveCountdown
              targetIso={recallDeadlineIso}
              label="20% Recall Hold Window"
              expiredLabel="7-Day Window Closed — Pending Final Settlement"
              tone="info"
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-sx-green-tint border border-sx-green-border space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-green-text block">
                80% Released to Seller Balance
              </span>
              <span className="text-xl font-black font-mono text-sx-ink block">
                {formatCurrency(initialReleasedAmount, order.currency)}
              </span>
              <span className="text-[11px] text-sx-ink-soft block">
                Already credited to seller&apos;s Available Balance upon handover confirmation.
              </span>
            </div>

            <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-amber-text block">
                20% Held in Escrow Protection
              </span>
              <span className="text-xl font-black font-mono text-sx-ink block">
                {formatCurrency(heldRecallAmount, order.currency)}
              </span>
              <span className="text-[11px] text-sx-ink-soft block">
                Remains held after the 7-day window until the Escrow Desk completes reconciliation; the deadline alone does not credit a balance.
              </span>
            </div>
          </div>

          {recallClaim && (
            <div className="p-3.5 rounded-xl bg-sx-red-tint border border-sx-red-border text-xs space-y-1">
              <p className="font-bold text-sx-red-text">
                Active Recall Claim Filed ({recallClaim.status.replace(/_/g, " ")})
              </p>
              {recallClaim.konamiNoticeReference && (
                <p className="text-[11px] font-mono text-sx-ink-soft">
                  Konami Reference: {recallClaim.konamiNoticeReference}
                </p>
              )}
            </div>
          )}

          {isBuyer ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink-soft leading-relaxed">
                Keep your Konami 2-Step Verification active and preserve all emails from Konami support. If the seller recovers or pulls back the account before the 7-day window closes, report it immediately below to freeze the held{" "}
                <strong className="text-sx-ink">
                  {formatCurrency(heldRecallAmount, order.currency)}
                </strong>{" "}
                for moderator review.
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => setIsRecallModalOpen(true)}
                >
                  <ShieldAlert className="w-4 h-4 mr-1.5" />
                  <span>Report Account Recovered &amp; Freeze 20% Hold</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsRevealModalOpen(true)}
                >
                  <KeyRound className="w-4 h-4 mr-1.5" />
                  <span>View Vault Credentials</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsReceiptModalOpen(true)}
                >
                  <FileText className="w-4 h-4 mr-1.5" />
                  <span>Order Record</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink-soft leading-relaxed">
                80% of your net payout (
                <strong className="text-sx-ink">
                  {formatCurrency(initialReleasedAmount, order.currency)}
                </strong>
                ) is already available in your{" "}
                <Link
                  href="/dashboard/seller"
                  className="text-sx-green-text font-bold underline"
                >
                  Seller Wallet
                </Link>
                . The remaining 20% (
                <strong className="text-sx-ink">
                  {formatCurrency(heldRecallAmount, order.currency)}
                </strong>
                ) stays protected for 7 days and is released once the Escrow Desk completes the release checks.
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Link href="/dashboard/seller">
                  <Button variant="primary" size="sm">
                    <span>Open Seller Wallet</span>
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsReceiptModalOpen(true)}
                >
                  <FileText className="w-4 h-4 mr-1.5" />
                  <span>Order Record</span>
                </Button>
              </div>
            </div>
          )}

          <SellerRatingBox
            orderId={order.id}
            sellerName={order.seller?.username}
            isBuyer={isBuyer}
          />
        </div>
      )}

      {/* Stage 5: Order Completed */}
      {currentStatus === "completed" && (
        <div className="bg-sx-canvas border border-sx-border rounded-2xl p-6 space-y-4 shadow-panel">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink">Order Completed</h3>
              <p className="text-xs text-sx-muted">
                Seller proceeds are recorded in the available platform balance; any M-Pesa withdrawal is separate.
              </p>
            </div>
          </div>
          <p className="text-xs text-sx-ink-soft leading-relaxed">
            {isBuyer
              ? "Account access confirmed and settled. The seller's proceeds were credited to their available platform balance; this is not proof of an M-Pesa withdrawal. Enjoy your new eFootball squad!"
              : `Net proceeds of ${formatCurrency(order.seller_net_amount, order.currency)} were credited to your available platform balance. Any M-Pesa withdrawal requires a separate request and manual review.`}
          </p>

          <SellerRatingBox
            orderId={order.id}
            sellerName={order.seller?.username}
            isBuyer={isBuyer}
          />

          {/* Post-Release Dispute Review Box */}
          <div className="p-4 rounded-xl bg-sx-subtle border border-sx-amber-border space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-sx-amber-text flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-sx-amber-text" />
                  <span>Konami Post-Release Dispute Review</span>
                </h4>
                <p className="text-[11px] text-sx-muted mt-1 leading-relaxed">
                  Report suspected Konami ID recovery, an undisclosed Google Play link, or account damage with evidence. Moderators review the claim; opening a post-release dispute does not automatically hold seller funds or reverse an M-Pesa transfer already sent. Any reimbursement is a separate manual decision.
                </p>
              </div>
              {isParty && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setIsDisputeModalOpen(true)}
                  className="shrink-0 font-bold cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4 mr-1.5" />
                  Raise Post-Release Dispute
                </Button>
              )}
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <Button
              variant="gold"
              size="sm"
              onClick={() => setIsReceiptModalOpen(true)}
              className="font-bold cursor-pointer"
            >
              <FileText className="w-4 h-4 mr-1.5" />
              Print / Save Order Record
            </Button>
          </div>
        </div>
      )}

      {/* Stage 6: Disputed */}
      {currentStatus === "disputed" && (
        <div className="space-y-4">
          {recallClaim && (
            <div className="p-4 rounded-2xl bg-sx-red-tint border border-sx-red-border text-xs space-y-1">
              <p className="font-bold text-sx-red-text">
                Account Recovery Claim Active ({recallClaim.status.replace(/_/g, " ")})
              </p>
              {recallClaim.konamiNoticeReference && (
                <p className="font-mono text-[11px] text-sx-ink-soft">
                  Konami Support Ref: {recallClaim.konamiNoticeReference}
                </p>
              )}
              <p className="text-[11px] text-sx-ink-soft">
                Held funds are frozen pending admin review of the uploaded evidence locker below.
              </p>
            </div>
          )}
          <DisputeEvidenceLocker order={order} currentUserId={currentUserId} />
        </div>
      )}

      {/* Stage 7: Cancelled / Refunded Terminal States */}
      {isClosedTerminal && (
        <div className="bg-sx-canvas border border-sx-border rounded-2xl p-6 space-y-4 shadow-panel">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                currentStatus === "refunded"
                  ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                  : "bg-sx-stone border-sx-border text-sx-muted"
              }`}
            >
              {currentStatus === "refunded" ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <XCircle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink">
                {currentStatus === "refunded"
                  ? "Refund Decision Recorded · Manual Transfer Unconfirmed"
                  : "Order Cancelled"}
              </h3>
              <p className="text-xs text-sx-muted">
                {currentStatus === "refunded"
                  ? "This order was resolved in favor of a buyer refund."
                  : "This status alone does not prove that no Till transfer was sent."}
              </p>
            </div>
          </div>

          <p className="text-xs text-sx-ink-soft leading-relaxed">
            {currentStatus === "refunded"
              ? "Approved M-Pesa refunds are arranged manually by the Escrow Desk; this status records the refund decision and does not confirm that funds have arrived on your handset yet. Contact our Escrow Desk on WhatsApp for the M-Pesa reversal reference."
              : "Do not start another checkout for this squad on the basis of a cancelled status or elapsed hold. A past Till transfer may still need statement reconciliation; contact the Escrow Desk with your order number or receipt."}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {currentStatus === "cancelled" && order.listing_id && (
              <Link href={`/listings/${order.listing_id}`}>
                <Button variant="primary" size="sm">
                  <span>View Squad Listing</span>
                </Button>
              </Link>
            )}
            <Link
              href={
                order.listing?.platform
                  ? `/browse?platform=${encodeURIComponent(order.listing.platform)}`
                  : "/browse"
              }
            >
              <Button variant="secondary" size="sm">
                <span>Browse Similar Squads</span>
              </Button>
            </Link>
            {currentStatus === "refunded" && (
              <a
                href={`https://wa.me/254105472373?text=${encodeURIComponent(
                  `Hello eFootballMarket Escrow Desk, I am checking manual M-Pesa refund transfer status for Order #${order.order_number}.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs font-bold hover:bg-sx-stone transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Check Refund Transfer on WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <MpesaPaymentModal
        orderId={order.id}
        orderNumber={order.order_number}
        amount={order.total_amount}
        currency={order.currency}
        defaultPhone={viewerPhone}
        initialMode={paymentModalMode}
        allowStkPayment={false}
        isSwapTopUp={isSwapOrder}
        initialSubmittedReceipt={paymentMeta?.submittedReceipt || null}
        initialFailedReason={paymentMeta?.failedReason || null}
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onSuccess={() => {
          setIsPaymentModalOpen(false);
          refreshPage();
        }}
      />

      <CredentialsRevealModal
        orderId={order.id}
        isOpen={isRevealModalOpen && !isSwapOrder}
        isSeller={isSeller}
        deliverySide="seller"
        onClose={() => setIsRevealModalOpen(false)}
        onConfirmedRelease={() => {
          setIsRevealModalOpen(false);
          refreshPage();
        }}
        onOpenDispute={() => {
          setIsRevealModalOpen(false);
          setIsDisputeModalOpen(true);
        }}
      />

      <DisputeModal
        orderId={order.id}
        isOpen={isDisputeModalOpen}
        isCompleted={currentStatus === "completed"}
        onClose={() => setIsDisputeModalOpen(false)}
        onDisputeSubmitted={() => {
          setIsDisputeModalOpen(false);
          refreshPage();
        }}
      />

      <RecallClaimModal
        orderId={order.id}
        orderNumber={order.order_number}
        open={isRecallModalOpen}
        onClose={() => setIsRecallModalOpen(false)}
        onSubmitted={refreshPage}
      />

      <KonamiTransferChecklistModal
        isOpen={isChecklistModalOpen}
        onClose={() => setIsChecklistModalOpen(false)}
      />

      <EscrowReceiptModal
        order={order}
        status={currentStatus}
        mpesaReceiptRef={
          isBuyer || isAdminOnly ? paymentMeta?.mpesaReceiptRef || null : null
        }
        isOpen={isReceiptModalOpen && currentStatus !== "payment_pending" && !isClosedTerminal}
        onClose={() => setIsReceiptModalOpen(false)}
      />
    </div>
  );
}
