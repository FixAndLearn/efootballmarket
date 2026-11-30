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
import { MpesaPaymentModal } from "@/components/payments/MpesaPaymentModal";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { EscrowState, Order, OrderStatus } from "@/types/database";
import { AlertCircle, AlertTriangle, CheckCircle2, Clock, FileText, KeyRound, Lock, MessageSquare, Repeat2, Send, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";

export interface OrderEscrowControllerProps {
  order: Order;
  currentUserId: string;
}

export function OrderEscrowController({ order, currentUserId }: OrderEscrowControllerProps) {
  const router = useRouter();
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isRevealModalOpen, setIsRevealModalOpen] = useState(false);
  const [revealSide, setRevealSide] = useState<"seller" | "buyer">("seller");
  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
  const [isRecallModalOpen, setIsRecallModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);

  const isBuyer = currentUserId === order.buyer_id;
  const isSeller = currentUserId === order.seller_id;
  const isSwapOrder = order.order_type === "swap";
  const sellerDelivered = Boolean(order.escrow?.delivered_at);
  const buyerDelivered = Boolean(order.escrow?.swap_buyer_delivered_at);
  const sellerConfirmed = Boolean(order.escrow?.swap_seller_confirmed_at);
  const buyerConfirmed = Boolean(order.escrow?.swap_buyer_confirmed_at);
  const [swapConfirming, setSwapConfirming] = useState(false);
  const [swapError, setSwapError] = useState("");

  const [currentStatus, setCurrentStatus] = useState<OrderStatus | string>(order.status);
  const [currentEscrowState, setCurrentEscrowState] = useState<EscrowState>(
    (order.escrow?.escrow_state || "pending") as EscrowState
  );

  const [stepLogin, setStepLogin] = useState(false);
  const [stepPassword, setStepPassword] = useState(false);
  const [stepEmail, setStepEmail] = useState(false);
  const [step2FA, setStep2FA] = useState(false);
  const [stepUnlink, setStepUnlink] = useState(false);
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [releasingFunds, setReleasingFunds] = useState(false);
  const [releaseError, setReleaseError] = useState("");

  // Sync prop changes
  useEffect(() => {
    setCurrentStatus(order.status);
  }, [order.status]);

  useEffect(() => {
    if (order.escrow?.escrow_state) {
      setCurrentEscrowState(order.escrow.escrow_state as EscrowState);
    }
  }, [order.escrow?.escrow_state]);

  // Real-time synchronization for order state across buyers & sellers
  useEffect(() => {
    try {
      const supabase = createClient();
      const channel = supabase
        .channel(`escrow-order-live-${order.id}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "orders",
            filter: `id=eq.${order.id}`,
          },
          (payload: any) => {
            if (payload.new && payload.new.status) {
              setCurrentStatus(payload.new.status);
              router.refresh();
            }
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "escrow_accounts",
            filter: `order_id=eq.${order.id}`,
          },
          (payload: any) => {
            if (payload.new && payload.new.escrow_state) {
              setCurrentEscrowState(payload.new.escrow_state as EscrowState);
            }
            router.refresh();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "account_deliveries",
            filter: `order_id=eq.${order.id}`,
          },
          () => {
            setCurrentStatus((prev) => (prev === "escrow_locked" ? "seller_delivered" : prev));
            setCurrentEscrowState((prev) => (prev === "waiting_for_seller" ? "seller_delivered" : prev));
            router.refresh();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    } catch (e) {
      console.warn("Realtime order channel error:", e);
    }
  }, [order.id, router]);

  // If order is payment_pending, poll gently every 2s to catch payments automatically
  useEffect(() => {
    if (currentStatus !== "payment_pending") return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/payments/status?orderId=${encodeURIComponent(order.id)}&_t=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              "Pragma": "no-cache",
              "Cache-Control": "no-cache, no-store, must-revalidate",
            },
          }
        );
        if (res.ok) {
          const data = await res.json();
          if (data.status === "completed") {
            clearInterval(interval);
            setCurrentStatus("escrow_locked");
            setCurrentEscrowState("payment_received");
            router.refresh();
          }
        }
      } catch (e) {
        // quiet fallback
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [order.id, currentStatus, router]);

  const refreshPage = () => {
    router.refresh();
  };

  const handleConfirmAndRelease = async () => {
    if (!stepLogin || !stepPassword || !stepEmail || !step2FA || !stepUnlink) {
      setReleaseError("Please verify all 5 security transfer checkpoints (Login, Password, Email, 2FA, & Unlinking) before releasing escrow funds.");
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

  const handleConfirmSwapSide = async () => {
    setSwapConfirming(true);
    setSwapError("");
    try {
      const res = await fetch("/api/escrow/swap-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not confirm swap side.");
      refreshPage();
    } catch (err: any) {
      setSwapError(err.message || "Could not confirm swap side.");
    } finally {
      setSwapConfirming(false);
    }
  };

  const openRevealForSide = (side: "seller" | "buyer") => {
    setRevealSide(side);
    setIsRevealModalOpen(true);
  };

  return (
    <div className="space-y-6">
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
                  Both traders encrypt Konami IDs into the vault before confirming receipt. Neither squad settles alone.
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-sx-canvas border border-sx-green-border text-[11px] font-bold text-sx-green-text">
              {(sellerConfirmed ? 1 : 0) + (buyerConfirmed ? 1 : 0)} / 2 Confirmed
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
              <span className={`text-[11px] font-semibold mt-1 block ${sellerDelivered ? "text-sx-green-text" : "text-sx-amber-text"}`}>
                {sellerDelivered ? "✓ Credentials Encrypted" : "Waiting Seller Delivery"}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                Buyer&apos;s Trade-In Squad
              </span>
              <span className="font-bold text-sx-ink line-clamp-1 mt-0.5 block">
                {order.swap_buyer_listing?.title || order.swap_summary || "Trade-In Konami Squad"}
              </span>
              <span className={`text-[11px] font-semibold mt-1 block ${buyerDelivered ? "text-sx-green-text" : "text-sx-amber-text"}`}>
                {buyerDelivered ? "✓ Trade-In Encrypted" : "Waiting Buyer Delivery"}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                M-Pesa Top-Up Escrow
              </span>
              <span className="font-mono font-extrabold text-sx-green-text text-sm mt-0.5 block">
                {formatCurrency(order.total_amount, order.currency)}
              </span>
              <span className="text-[11px] text-sx-muted mt-1 block">
                Releases only when both sides confirm
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Escrow Progress Stepper */}
      <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-xs uppercase font-bold text-sx-muted tracking-wider">
            Transaction Lifecycle &amp; Escrow State
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsChecklistModalOpen(true)}
              className="text-xs text-sx-green-text hover:text-sx-green-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-green-tint border border-sx-green-border px-2.5 py-1.5 rounded-xl shadow-sm"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
              <span>Handover Guide &amp; Rules</span>
            </button>
            {currentStatus !== "payment_pending" && currentStatus !== "cancelled" && currentStatus !== "refunded" && (
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(true)}
                className="text-xs text-sx-amber-text hover:text-sx-amber-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-pitch-card border border-pitch-border px-2.5 py-1.5 rounded-xl"
              >
                <FileText className="w-3.5 h-3.5 text-sx-amber-text shrink-0" />
                <span>Order Record</span>
              </button>
            )}
            {currentStatus === "recall_window" && order.buyer_id === currentUserId && (
              <button
                type="button"
                onClick={() => setIsRecallModalOpen(true)}
                className="text-xs text-sx-red-text hover:text-sx-red-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-red-tint border border-sx-red-border px-2.5 py-1.5 rounded-xl shadow-sm"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-sx-red-text shrink-0" />
                <span>Account Recovered?</span>
              </button>
            )}
            {currentStatus !== "payment_pending" && currentStatus !== "cancelled" && currentStatus !== "refunded" && currentStatus !== "disputed" && (
              <button
                type="button"
                onClick={() => setIsDisputeModalOpen(true)}
                className="text-xs text-sx-red-text hover:text-sx-red-text flex items-center gap-1.5 font-bold transition-colors cursor-pointer bg-sx-red-tint border border-sx-red-border px-2.5 py-1.5 rounded-xl shadow-sm"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-sx-red-text shrink-0" />
                <span>{currentStatus === "completed" ? "Post-Release Dispute" : "Raise Dispute"}</span>
              </button>
            )}
          </div>
        </div>
        <EscrowStatusStepper state={currentEscrowState} />
      </div>

      {/* Stage 1: Payment Pending (Buyer STK Push Trigger) */}
      {currentStatus === "payment_pending" && (
        <div className="bg-sx-canvas border border-sx-amber-border rounded-2xl p-5 sm:p-6 shadow-xl space-y-4 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-pitch-border/80">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text shrink-0 shadow-inner">
                <Smartphone className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-sx-ink font-display">Awaiting M-Pesa Deposit</h3>
                  <span className="text-[10px] font-bold text-sx-amber-text bg-sx-amber-tint px-2 py-0.5 rounded-full border border-sx-amber-border">
                    Safaricom Till 1572931
                  </span>
                </div>
                <p className="text-xs text-sx-ink-soft mt-0.5">
                  Deposit escrow amount to unlock seller credentials &amp; encrypted chat.
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-[11px] text-sx-muted block font-medium">Payable Total</span>
              <span className="text-2xl font-black text-sx-green-text font-mono tracking-tight">
                {formatCurrency(order.total_amount, order.currency)}
              </span>
            </div>
          </div>

          {isBuyer ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-pitch-card border border-pitch-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">1</span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">Tap Pay to trigger M-Pesa prompt on phone</span>
                </div>
                <div className="p-2.5 rounded-xl bg-pitch-card border border-pitch-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">2</span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">Enter your Safaricom PIN on handset</span>
                </div>
                <div className="p-2.5 rounded-xl bg-pitch-card border border-pitch-border flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">3</span>
                  <span className="text-sx-ink-soft text-[11px] leading-tight">Payment is recorded after provider confirmation</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
                <Button
                  variant="gold"
                  size="lg"
                  onClick={() => setIsPaymentModalOpen(true)}
                  className="w-full sm:w-auto font-bold shadow-lg shadow-amber-500/10 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 mr-2" />
                  Pay via M-Pesa STK Push
                </Button>
                <span className="text-[11px] text-sx-muted flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
                  <span>Refunds depend on evidence review; approved M-Pesa transfers are arranged manually.</span>
                </span>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border text-xs text-sx-ink-soft flex items-center gap-3">
              <Clock className="w-4 h-4 text-sx-amber-text shrink-0 animate-spin" />
              <span>
                Awaiting buyer M-Pesa settlement into Safaricom Till 1572931. <strong>Do NOT share account credentials</strong> until escrow confirmation illuminates.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Stage 2 & 3 for Dual-Sided Swap Escrow */}
      {isSwapOrder && (currentStatus === "escrow_locked" || currentStatus === "seller_delivered") && (
        <div className="space-y-5">
          {/* Step A: My Side Delivery */}
          {(isSeller ? !sellerDelivered : isBuyer ? !buyerDelivered : false) ? (
            <CredentialsDeliveryForm
              orderId={order.id}
              deliverySide={isSeller ? "seller" : "buyer"}
              heading={
                isSeller
                  ? "Step 1: Deliver Your Squad Konami Credentials"
                  : "Step 1: Deliver Your Trade-In Squad Konami Credentials"
              }
              onDelivered={refreshPage}
            />
          ) : (
            <div className="bg-pitch-surface border border-sx-green-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-sx-green-text flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Your Side Credentials Encrypted in Vault</span>
                </h3>
                <p className="text-xs text-sx-muted mt-0.5">
                  Your counterparty can now inspect and verify your Konami ID handover.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => openRevealForSide(isSeller ? "seller" : "buyer")}
              >
                <KeyRound className="w-4 h-4 mr-1.5" />
                <span>View What I Delivered</span>
              </Button>
            </div>
          )}

          {/* Step B: Counterparty Inspection & Mutual Swap Confirmation */}
          <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-sx-ink">
                  Step 2: Inspect Counterparty Squad &amp; Confirm Mutual Handover
                </h3>
                <p className="text-xs text-sx-muted mt-0.5">
                  Verify squad players, change email + password + 2FA, and confirm zero Google Play / Apple Game Center links before clicking confirm.
                </p>
              </div>
              <Link href={`/orders/${order.id}/chat`} className="shrink-0">
                <Button variant="primary" size="sm">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Open OTP Chat</span>
                </Button>
              </Link>
            </div>

            {(isBuyer ? sellerDelivered : buyerDelivered) ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-sx-ink">
                      {isBuyer ? "Seller's Squad Credentials Ready" : "Buyer's Trade-In Credentials Ready"}
                    </h4>
                    <p className="text-xs text-sx-muted mt-0.5">
                      Open the encrypted vault to log into eFootball and verify ownership.
                    </p>
                  </div>
                  <Button
                    variant="gold"
                    size="sm"
                    onClick={() => openRevealForSide(isBuyer ? "seller" : "buyer")}
                  >
                    <KeyRound className="w-4 h-4 mr-1.5" />
                    <span>Reveal Counterparty Credentials</span>
                  </Button>
                </div>

                {swapError && (
                  <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{swapError}</span>
                  </div>
                )}

                {(isSeller ? sellerConfirmed : buyerConfirmed) ? (
                  <div className="p-4 rounded-xl bg-sx-green-tint border border-sx-green-border text-xs text-sx-green-text font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      You confirmed receipt! Waiting for your counterparty&apos;s confirmation to finalize the swap and release the KES {Number(order.total_amount).toLocaleString()} top-up.
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <Button
                      variant="gold"
                      size="lg"
                      className="w-full sm:flex-1 font-bold"
                      onClick={handleConfirmSwapSide}
                      isLoading={swapConfirming}
                      disabled={!(sellerDelivered && buyerDelivered)}
                    >
                      <ShieldCheck className="w-4 h-4 mr-2" />
                      <span>
                        {sellerDelivered && buyerDelivered
                          ? "Confirm Squad Received & Bound (My Side)"
                          : "Waiting for Both Sides to Deliver First"}
                      </span>
                    </Button>
                    <Button
                      variant="danger"
                      size="md"
                      className="w-full sm:w-auto"
                      onClick={() => setIsDisputeModalOpen(true)}
                    >
                      <ShieldAlert className="w-4 h-4 mr-2" />
                      <span>Dispute Swap</span>
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text flex items-center gap-2.5">
                <Clock className="w-4 h-4 shrink-0 animate-pulse" />
                <span>
                  Waiting for your counterparty to submit encrypted Konami credentials above before inspection begins.
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stage 2: Escrow Locked (Seller delivering credentials via form or chat) */}
      {!isSwapOrder && currentStatus === "escrow_locked" && (
        <div>
          {isSeller ? (
            <CredentialsDeliveryForm orderId={order.id} onDelivered={refreshPage} />
          ) : (
            <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sx-info-tint border border-sx-info-border flex items-center justify-center text-sx-info-text">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-sx-ink">Payment Secured in Escrow (Funds Safely Held)</h3>
                  <p className="text-xs text-sx-muted">
                    Safaricom Till 1572931 custody active. Seller cannot withdraw funds until you confirm full access.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-pitch-card border border-pitch-border text-xs text-sx-ink-soft space-y-1.5">
                <span className="font-bold text-sx-ink block">Escrow Protection &amp; Handover Protocol:</span>
                <p className="text-sx-ink-soft">
                  The seller will deliver credentials either using the encrypted vault OR by communicating directly with you in the <strong>Order Chat</strong> to the right.
                </p>
              </div>

              {/* Handover Verification Card (In case seller provides credentials in chat) */}
              <div className="p-4 rounded-xl bg-pitch-card/70 border border-sx-green-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-sx-green-text flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Received Credentials via Chat or Form? Verify Here:</span>
                    </h4>
                    <p className="text-[11px] text-sx-muted mt-0.5">
                      You do not have to wait if the seller assists you directly in chat. Verify all 5 points before releasing funds.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsChecklistModalOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sx-green-text hover:text-sx-green-text underline underline-offset-2 shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>View Visual 6-Step Guide</span>
                  </button>
                </div>

                <div className="space-y-2 pt-2 border-t border-pitch-border/60 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft select-none">
                    <input
                      type="checkbox"
                      checked={stepLogin}
                      onChange={(e) => setStepLogin(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500"
                    />
                    <span><strong>1. Account Inspection:</strong> Logged into eFootball and confirmed squad players, OVR, and Epics match the listing.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft select-none">
                    <input
                      type="checkbox"
                      checked={stepEmail}
                      onChange={(e) => setStepEmail(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500"
                    />
                    <span><strong>2. Primary Email Binding:</strong> Changed registered email at <em>my.konami.net</em> to my own email and confirmed OTP code.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft select-none">
                    <input
                      type="checkbox"
                      checked={stepPassword}
                      onChange={(e) => setStepPassword(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500"
                    />
                    <span><strong>3. Password &amp; Security:</strong> Updated Konami ID password and security question to new private combinations.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft select-none">
                    <input
                      type="checkbox"
                      checked={step2FA}
                      onChange={(e) => setStep2FA(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500"
                    />
                    <span><strong>4. Two-Step Verification (2FA):</strong> Enabled 2-Step OTP on my own phone to block previous owner access.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft select-none">
                    <input
                      type="checkbox"
                      checked={stepUnlink}
                      onChange={(e) => setStepUnlink(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500"
                    />
                    <span className="text-sx-red-text">
                      <strong>5. Verified ZERO Google-Play Link (&quot;Googling&quot;):</strong> Checked in-game <em>Extras &rarr; Support &rarr; Link Data</em> and confirmed Google Play Games says <strong>&quot;Not Linked&quot;</strong>. (If linked, STOP &amp; Dispute).
                    </span>
                  </label>
                </div>

                {releaseError && (
                  <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{releaseError}</span>
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                  <Button
                    variant="gold"
                    size="md"
                    className="w-full sm:flex-1 font-bold"
                    onClick={handleConfirmAndRelease}
                    isLoading={releasingFunds}
                    disabled={!stepLogin || !stepPassword || !stepEmail || !step2FA || !stepUnlink}
                  >
                    <ShieldCheck className="w-4 h-4 mr-2" />
                    Complete Handover &amp; Release Funds to Seller
                  </Button>

                  <Button
                    variant="danger"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={() => setIsDisputeModalOpen(true)}
                  >
                    <ShieldAlert className="w-4 h-4 mr-1.5" />
                    Report Problem / Dispute
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage 3: Seller Delivered (Buyer Reviewing & 2-Way Code Transfer Window) */}
      {!isSwapOrder && currentStatus === "seller_delivered" && (
        <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-sx-ink">
                  {isBuyer ? "Account Handover in Progress (2-Way Code Transfer)" : "Credentials Delivered — Handover Active"}
                </h3>
                <p className="text-xs text-sx-muted">24-Hour Security & Binding Window Active</p>
              </div>
            </div>
          </div>

          {isBuyer ? (
            <div className="space-y-4 pt-1">
              <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text space-y-1.5">
                <span className="font-bold text-sx-amber-text block">Two-Way Verification in Progress:</span>
                <p>
                  Konami ID security requires login OTP codes and email change confirmations. View opening credentials below, log into eFootball, and use the <strong>Order Chat</strong> to get the 2-step codes from the seller so you can change <strong>both the password and registered email address</strong>.
                </p>
              </div>

              {/* Step 1: Opening Credentials */}
              <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">1</span>
                    Opening Credentials Vault
                  </h4>
                  <p className="text-xs text-sx-muted mt-0.5">
                    Konami ID email & temporary opening login details.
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
              <div className="p-4 rounded-xl bg-sx-canvas border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">2</span>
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
              <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-sx-green-tint text-sx-green-text text-xs flex items-center justify-center font-bold">3</span>
                    Konami ID Handover Safety Checklist
                  </h4>
                  <button
                    type="button"
                    onClick={() => setIsChecklistModalOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-green-text hover:text-sx-green-text underline underline-offset-2"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>View Visual Handover Guide</span>
                  </button>
                </div>

                <p className="text-xs text-sx-muted">
                  Complete all 5 security protocols below before releasing escrow funds:
                </p>

                <div className="space-y-2.5 pt-1 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                    <input
                      type="checkbox"
                      checked={stepLogin}
                      onChange={(e) => setStepLogin(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500 focus:ring-brand-500/20"
                    />
                    <span><strong>1. Account Inspection:</strong> Logged in and verified all squad players, OVR, Epics, and Coin balances match the listing.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                    <input
                      type="checkbox"
                      checked={stepEmail}
                      onChange={(e) => setStepEmail(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500 focus:ring-brand-500/20"
                    />
                    <span><strong>2. Primary Email Binding:</strong> Changed registered email at <em>my.konami.net</em> to my own personal email and confirmed OTP code.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                    <input
                      type="checkbox"
                      checked={stepPassword}
                      onChange={(e) => setStepPassword(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500 focus:ring-brand-500/20"
                    />
                    <span><strong>3. Password & Security:</strong> Updated Konami ID password and security question to new private combinations.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                    <input
                      type="checkbox"
                      checked={step2FA}
                      onChange={(e) => setStep2FA(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500 focus:ring-brand-500/20"
                    />
                    <span><strong>4. Two-Step Verification (2FA):</strong> Enabled Konami 2-Step OTP on my own handset to block previous owner access.</span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer text-sx-ink-soft hover:text-sx-ink select-none">
                    <input
                      type="checkbox"
                      checked={stepUnlink}
                      onChange={(e) => setStepUnlink(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-pitch-border text-brand-500 focus:ring-brand-500/20"
                    />
                    <span className="text-sx-red-text">
                      <strong>5. Verified ZERO Google-Play Link (&quot;Googling&quot;):</strong> Checked in-game <em>Extras &rarr; Support &rarr; Link Data</em> and confirmed Google Play Games says <strong>&quot;Not Linked&quot;</strong>. (If linked, STOP &amp; Dispute).
                    </span>
                  </label>
                </div>

                <div className="pt-1 flex items-center justify-between text-[11px] text-sx-muted border-t border-pitch-border/60">
                  <span>Completed: <strong>{[stepLogin, stepEmail, stepPassword, step2FA, stepUnlink].filter(Boolean).length} / 5</strong></span>
                  <a
                    href="https://my.konami.net"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sx-amber-text hover:text-sx-amber-text font-semibold"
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
              <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                <Button
                  variant="gold"
                  size="lg"
                  className="w-full sm:flex-1 font-bold"
                  onClick={handleConfirmAndRelease}
                  isLoading={releasingFunds}
                  disabled={!stepLogin || !stepPassword || !stepEmail || !step2FA || !stepUnlink}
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
            </div>
          ) : (
            <div className="space-y-4 pt-1">
              <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text space-y-2">
                <span className="font-bold text-sx-amber-text block text-sm">Action Needed in Order Chat:</span>
                <p>
                  The buyer is currently attempting login and updating the Konami account. Open the dedicated <strong>Order Chat Page</strong> to send the <strong>6-digit OTP codes</strong> when prompted!
                </p>
                <p className="text-[11px] text-sx-amber-text">
                  Once the buyer finishes binding both their password and email, the escrow funds will be cleared automatically to your Available Balance.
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
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage 4: Order Completed */}
      {currentStatus === "completed" && (
        <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-sx-ink">Order Completed</h3>
              <p className="text-xs text-sx-muted">Seller proceeds are recorded in the available platform balance; any M-Pesa withdrawal is separate.</p>
            </div>
          </div>
          <p className="text-xs text-sx-ink-soft">
            {isBuyer
              ? "Account access confirmed. The seller's proceeds were credited to their available platform balance; this is not proof of an M-Pesa withdrawal. Enjoy your new eFootball squad!"
              : `Net proceeds of ${formatCurrency(order.seller_net_amount, order.currency)} were credited to your available platform balance. Any M-Pesa withdrawal requires a separate request and manual review.`}
          </p>

          <SellerRatingBox
            orderId={order.id}
            sellerName={order.seller?.username}
            isBuyer={isBuyer}
          />

          {/* Post-Release Dispute Review Box */}
          <div className="p-4 rounded-xl bg-pitch-card/80 border border-sx-amber-border space-y-3">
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
              <Button
                variant="danger"
                size="sm"
                onClick={() => setIsDisputeModalOpen(true)}
                className="shrink-0 font-bold shadow-md cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4 mr-1.5" />
                Raise Post-Release Dispute
              </Button>
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <Button
              variant="gold"
              size="sm"
              onClick={() => setIsReceiptModalOpen(true)}
              className="font-bold shadow-md cursor-pointer"
            >
              <FileText className="w-4 h-4 mr-1.5" />
              Print / Save Order Record
            </Button>
          </div>
        </div>
      )}

      {/* Stage 5: Disputed */}
      {currentStatus === "disputed" && (
        <DisputeEvidenceLocker order={order} currentUserId={currentUserId} />
      )}

      {/* Modals */}
      <MpesaPaymentModal
        orderId={order.id}
        orderNumber={order.order_number}
        amount={order.total_amount}
        currency={order.currency}
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onSuccess={() => {
          setIsPaymentModalOpen(false);
          refreshPage();
        }}
      />

      <CredentialsRevealModal
        orderId={order.id}
        isOpen={isRevealModalOpen}
        isSeller={isSwapOrder ? revealSide === (isSeller ? "seller" : "buyer") : isSeller}
        deliverySide={isSwapOrder ? revealSide : "seller"}
        titleOverride={
          isSwapOrder
            ? revealSide === "buyer"
              ? "Buyer's Trade-In Konami Credentials"
              : "Seller's Squad Konami Credentials"
            : undefined
        }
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
      />

      <KonamiTransferChecklistModal
        isOpen={isChecklistModalOpen}
        onClose={() => setIsChecklistModalOpen(false)}
      />

      <EscrowReceiptModal
        order={order}
        status={currentStatus}
        isOpen={
          isReceiptModalOpen &&
          !["payment_pending", "cancelled", "refunded"].includes(currentStatus)
        }
        onClose={() => setIsReceiptModalOpen(false)}
      />
    </div>
  );
}
