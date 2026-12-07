import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  ShieldCheck,
  MessageCircle,
  MessageSquare,
  ExternalLink,
  Trophy,
  ShieldAlert,
  KeyRound,
  CheckCircle2,
  Coins,
  Shield,
  Check,
  Share2,
} from "lucide-react";
import {
  OrderDeliveryMeta,
  OrderEscrowController,
  OrderPaymentMeta,
  OrderRecallClaimMeta,
} from "@/components/escrow/OrderEscrowController";
import { OrderCopyButton } from "@/components/orders/OrderCopyButton";
import {
  formatCurrency,
  formatCompactNumber,
  getKonamiIdStatusInfo,
  getPlatformLabel,
} from "@/lib/utils";
import { calculateEscrowCommission } from "@/lib/utils/commission";
import {
  getPublicStorefrontPath,
  sanitizePublicUsername,
} from "@/lib/security/publicSanitizer";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MessageService } from "@/services/messageService";
import { OrderService } from "@/services/orderService";
import { getCallerProfileSafe } from "@/lib/security/adminApi";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { isProvenPreProviderFailure } from "@/lib/mpesa/orderPaymentSafety";
import { OrderStatus } from "@/types/database";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface OrderPageProps {
  params: Promise<{
    id: string;
  }>;
}

const getStatusConfig = (status: OrderStatus | string) => {
  switch (status) {
    case "payment_pending":
      return {
        label: "Awaiting M-Pesa Deposit",
        colorClass: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border",
        icon: Clock,
      };
    case "escrow_locked":
      return {
        label: "Escrow Funded (12h Seller SLA)",
        colorClass: "bg-sx-green-tint text-sx-green-text border-sx-green-border",
        icon: ShieldCheck,
      };
    case "recall_window":
      return {
        label: "7-Day Recall Hold Active (80/20)",
        colorClass: "bg-sx-info-tint text-sx-info-text border-sx-info-border",
        icon: ShieldCheck,
      };
    case "seller_delivered":
    case "buyer_reviewing":
      return {
        label: "24h Buyer Inspection Active",
        colorClass: "bg-sx-info-tint text-sx-info-text border-sx-info-border",
        icon: KeyRound,
      };
    case "completed":
      return {
        label: "Completed & Settled",
        colorClass: "bg-sx-green-tint text-sx-green-text border-sx-green-border",
        icon: CheckCircle2,
      };
    case "disputed":
      return {
        label: "Dispute Under Review",
        colorClass: "bg-sx-red-tint text-sx-red-text border-sx-red-border",
        icon: ShieldAlert,
      };
    case "cancelled":
    case "refunded":
      return {
        label:
          status === "refunded"
            ? "Refund Approved · Manual Transfer Unconfirmed"
            : "Order Cancelled",
        colorClass: "bg-sx-stone text-sx-muted border-sx-border-strong",
        icon: Shield,
      };
    default:
      return {
        label: status.replace(/_/g, " ").toUpperCase(),
        colorClass: "bg-sx-stone text-sx-muted border-sx-border-strong",
        icon: Clock,
      };
  }
};

function formatNairobiDateTime(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return (
    new Date(ms).toLocaleString("en-KE", {
      timeZone: "Africa/Nairobi",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " EAT"
  );
}

/**
 * Runs before the loading shell is flushed.
 *
 * The page body calls notFound() when the order is missing, but by then the
 * root app/loading.tsx has already sent a 200 status, so the 404 never reached
 * the wire. Doing the existence check here keeps the status honest.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  try {
    const resolved = await Promise.resolve(params);
    if (!resolved?.id) {
      notFound();
    }

    const primaryClient = hasServiceRoleKey()
      ? createAdminClient()
      : await createServerSupabaseClient();
    const orderService = new OrderService(primaryClient);
    const order = await orderService.getOrderById(resolved.id);
    if (!order) {
      notFound();
    }

    return {
      title: `Order ${order.order_number}`,
      robots: { index: false, follow: false },
    };
  } catch (err: any) {
    if (err?.digest?.startsWith?.("NEXT_") || err?.digest === "NEXT_NOT_FOUND")
      throw err;
    return { title: "Order", robots: { index: false, follow: false } };
  }
}

export default async function OrderDetailPage({ params }: OrderPageProps) {
  const resolved = await Promise.resolve(params);
  const supabase = await createServerSupabaseClient();
  const primaryClient = hasServiceRoleKey() ? createAdminClient() : supabase;
  const orderService = new OrderService(primaryClient);

  const [authResult, order] = await Promise.all([
    supabase.auth.getUser(),
    orderService.getOrderById(resolved.id),
  ]);

  if (!order) {
    notFound();
  }

  const user = authResult.data.user;
  if (!user) {
    redirect(`/login?redirect=/orders/${resolved.id}`);
  }

  const viewerProfile = await getCallerProfileSafe(supabase, user.id);

  const isAdmin = isUserAdmin(
    user.email,
    viewerProfile?.role,
    viewerProfile?.is_suspended
  );
  if (order.buyer_id !== user.id && order.seller_id !== user.id && !isAdmin) {
    redirect("/dashboard/buyer");
  }

  const isBuyer = order.buyer_id === user.id;
  const isSeller = order.seller_id === user.id;
  const isAdminOnly = isAdmin && !isBuyer && !isSeller;

  const messageService = new MessageService(primaryClient);
  const conversation = await messageService.getOrCreateOrderConversation(
    order.id,
    order.buyer_id,
    order.seller_id
  );

  const [messages, paymentRes, deliveryRes, recallRes] = await Promise.all([
    messageService.getMessages(conversation.id),
    primaryClient
      .from("payments")
      .select(
        "status, mpesa_receipt_number, checkout_request_id, merchant_request_id, result_desc, raw_callback, completed_at, created_at",
        { count: "exact" }
      )
      .eq("order_id", order.id)
      .order("created_at", { ascending: false }),
    primaryClient
      .from("account_deliveries")
      .select(
        "delivered_at, buyer_confirmed_at, encrypted_backup_codes, transfer_instructions"
      )
      .eq("order_id", order.id)
      .eq("delivery_side", "seller")
      .maybeSingle(),
    primaryClient
      .from("account_recall_claims")
      .select("id, status, konami_notice_reference, created_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const paymentRows = Array.isArray(paymentRes.data) ? paymentRes.data : [];
  const paymentHistoryVerified = hasServiceRoleKey() && !paymentRes.error &&
    paymentRes.count === paymentRows.length;
  const relevantAttempts = paymentHistoryVerified
    ? paymentRows.filter((row) => !isProvenPreProviderFailure(row)) : [];
  const latestPayment = paymentHistoryVerified ? paymentRows[0] : null;
  const completedPayment = paymentHistoryVerified
    ? paymentRows.find((row) => row.status === "completed") : null;
  const claimPayment = paymentHistoryVerified
    ? paymentRows.find((row) => row.raw_callback?.buyer_submitted_receipt) : null;
  const rawCallback = latestPayment?.raw_callback || {};
  const paymentMeta: OrderPaymentMeta = {
    status: !paymentHistoryVerified ? "history_unavailable" :
      relevantAttempts.length > 1 ? "reconciliation_required" : latestPayment?.status || null,
    // An unreadable payment history is NEVER evidence that no attempt exists.
    hasPaymentAttempt: !paymentHistoryVerified || paymentRows.length > 0,
    mpesaReceiptRef:
      (isBuyer || isAdminOnly) && order.status !== "payment_pending" &&
      completedPayment?.mpesa_receipt_number
        ? String(completedPayment.mpesa_receipt_number) : null,
    submittedReceipt:
      (isBuyer || isAdminOnly) && claimPayment?.raw_callback?.buyer_submitted_receipt
        ? String(claimPayment.raw_callback.buyer_submitted_receipt) : null,
    failedReason:
      latestPayment?.status === "failed" && rawCallback?.ResultDesc
        ? String(rawCallback.ResultDesc) : null,
    completedAt: completedPayment?.completed_at || null,
  };

  const rawDelivery = deliveryRes.data as any;
  const deliveryMeta: OrderDeliveryMeta | null = rawDelivery
    ? {
        deliveredAt: rawDelivery.delivered_at || null,
        buyerConfirmedAt: rawDelivery.buyer_confirmed_at || null,
        hasBackupCodes: Boolean(rawDelivery.encrypted_backup_codes),
        hasInstructions: Boolean(rawDelivery.transfer_instructions),
      }
    : null;

  const rawRecall = recallRes.data as any;
  const recallClaim: OrderRecallClaimMeta | null = rawRecall
    ? {
        id: String(rawRecall.id),
        status: String(rawRecall.status),
        konamiNoticeReference: rawRecall.konami_notice_reference
          ? String(rawRecall.konami_notice_reference)
          : null,
        createdAt: String(rawRecall.created_at),
      }
    : null;

  const userMessages = messages.filter((m) => m.message_type !== "system");
  const lastMessage =
    userMessages[userMessages.length - 1] || messages[messages.length - 1] || null;

  const statusConfig = getStatusConfig(order.status);
  const StatusIcon = statusConfig.icon;

  const primaryImage =
    order.listing?.images?.find((img) => img.is_primary)?.image_url ||
    order.listing?.images?.[0]?.image_url ||
    null;

  const totalAmount = Number(order.total_amount || 0);
  const commissionFee =
    Number(order.platform_fee) > 0
      ? Number(order.platform_fee)
      : calculateEscrowCommission(totalAmount);
  const sellerNetAmount =
    Number(order.seller_net_amount) > 0
      ? Number(order.seller_net_amount)
      : Math.max(0, totalAmount - commissionFee);

  const orderUrl = `https://www.efootballmarket.co.ke/orders/${order.id}`;
  const shareOrderWhatsApp = `https://api.whatsapp.com/send?text=${encodeURIComponent(
    `eFootballMarket Escrow Order #${order.order_number} (${
      order.listing?.title || "Squad Transfer"
    }) — Open Order Room: ${orderUrl}`
  )}`;

  const rawCounterparty = isBuyer
    ? order.seller?.username
    : order.buyer?.username;
  const counterpartyName = sanitizePublicUsername(
    rawCounterparty || (isBuyer ? "Seller" : "Verified Buyer")
  );
  const sellerStorefrontHref =
    order.seller_id && isBuyer
      ? getPublicStorefrontPath(order.seller_id, order.seller?.username)
      : null;

  const konamiStatusInfo = order.listing?.konami_id_status
    ? getKonamiIdStatusInfo(order.listing.konami_id_status)
    : null;

  const escrowLockedAt =
    paymentMeta.completedAt || order.escrow?.created_at || order.created_at;
  const deliverySlaFormatted = formatNairobiDateTime(
    new Date(new Date(escrowLockedAt).getTime() + 12 * 60 * 60 * 1000).toISOString()
  );
  const inspectionDeadlineFormatted = formatNairobiDateTime(
    order.escrow?.inspection_deadline ||
      (deliveryMeta?.deliveredAt
        ? new Date(
            new Date(deliveryMeta.deliveredAt).getTime() + 24 * 60 * 60 * 1000
          ).toISOString()
        : null)
  );
  const recallDeadlineFormatted = formatNairobiDateTime(
    order.escrow?.recall_deadline || null
  );

  const currentStageMeta = (() => {
    switch (order.status) {
      case "payment_pending":
        return {
          stepIndex: 1,
          label: "Payment Pending",
          actor: "Buyer",
          deadline: "Before checkout session expires",
          evidence:
            "Save your Safaricom M-Pesa confirmation SMS for Till 1572931.",
          nextStep:
            "Once Till 1572931 confirms receipt, the squad locks and the seller's 12-hour delivery timer starts.",
        };
      case "escrow_locked":
        return {
          stepIndex: 2,
          label: "Payment Confirmed · Credentials Due",
          actor: "Seller",
          deadline: deliverySlaFormatted
            ? `Due by ${deliverySlaFormatted}`
            : "Within 12 hours of payment confirmation",
          evidence: "Keep all OTP and handover messages inside Order Chat.",
          nextStep:
            "Your 24-hour buyer inspection clock starts once the seller submits encrypted login credentials. If the seller misses 12 hours, open a dispute for moderator review.",
        };
      case "seller_delivered":
      case "buyer_reviewing":
        return {
          stepIndex: 3,
          label: "24-Hour Buyer Inspection Active",
          actor: "Buyer",
          deadline: inspectionDeadlineFormatted
            ? `Ends ${inspectionDeadlineFormatted}`
            : "24 hours from credential delivery timestamp",
          evidence:
            "Record one uncut screen video from Title Screen → Data Transfer through Extras → Support → Link Data and Game Plan.",
          nextStep:
            "After securing your email and 2FA, confirm the handover or raise a dispute. The 24-hour timer alone does not release the payout while scheduled decisions are paused.",
        };
      case "recall_window":
        return {
          stepIndex: 4,
          label: "7-Day Recall Hold · 80/20 Split Active",
          actor: "Buyer & Seller",
          deadline: recallDeadlineFormatted
            ? `20% unlocks ${recallDeadlineFormatted}`
            : "7 days from confirmation",
          evidence:
            "Keep every email from Konami support plus screenshots of my.konami.net showing your registered email.",
          nextStep:
            "80% of net proceeds have credited to the seller. The remaining 20% stays held through the 7-day recovery window and is released once the Escrow Desk completes the release checks.",
        };
      case "disputed":
        return {
          stepIndex: 4,
          label: "Dispute Opened · Review Pending",
          actor: "Moderator & Both Parties",
          deadline: "Evidence upload window: 12 hours · Review timing varies",
          evidence:
            "Upload your uncut first-login screen recording and Link Data screenshots in the Dispute Evidence Locker.",
          nextStep:
            "Seller-balance payout of held funds is paused during review. Any approved refund is arranged manually; this page does not confirm a transfer.",
        };
      case "completed":
        return {
          stepIndex: 5,
          label: "Order Completed · M-Pesa Payout Separate",
          actor: "Completed",
          deadline:
            "Seller M-Pesa withdrawals are a separate request, reviewed and paid out manually in Seller Earnings; an order status is not a payout receipt.",
          evidence:
            "Keep your my.konami.net 2-Step Verification active on your own email.",
          nextStep:
            "Order closed. Leave a verified buyer review below to help the community.",
        };
      case "refunded":
      case "cancelled":
      default:
        return {
          stepIndex: 5,
          label:
            order.status === "refunded"
              ? "Refund Decision Recorded · Manual Transfer Unconfirmed"
              : "Cancelled",
          actor: "Closed",
          deadline:
            order.status === "refunded"
              ? "Approved M-Pesa refunds are arranged manually; timing varies."
              : "Payment and listing clearance require statement reconciliation.",
          evidence:
            "Keep any M-Pesa confirmation or reversal reference; this order status is not proof of payment.",
          nextStep:
            order.status === "refunded"
              ? "This order is closed. Contact the Escrow Desk on WhatsApp to confirm M-Pesa transfer timing."
              : "A cancelled status does not prove no Till payment was sent. Contact the Escrow Desk with your order number or receipt before any new checkout for this squad.",
        };
    }
  })();

  const TIMELINE_STAGES = [
    { idx: 1, name: "1. Payment" },
    { idx: 2, name: "2. Vault Delivery (12h)" },
    { idx: 3, name: "3. Inspection (24h)" },
    {
      idx: 4,
      name:
        order.status === "disputed"
          ? "4. Dispute Review"
          : "4. 7d Recall Hold",
    },
    {
      idx: 5,
      name:
        order.status === "refunded"
          ? "5. Refund Decision"
          : order.status === "cancelled"
          ? "5. Cancelled"
          : "5. Settled",
    },
  ];

  const viewerPhone = isBuyer
    ? String(viewerProfile?.phone_number || "").trim()
    : "";

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-12 w-full space-y-6">
      {/* Top Header + Clean Page Switcher */}
      <div className="space-y-4 pb-4 border-b border-sx-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <Link
              href={isBuyer ? "/dashboard/buyer" : "/dashboard/seller"}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-muted hover:text-sx-ink transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to {isBuyer ? "Buyer" : "Seller"} Dashboard</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-sx-ink font-display tracking-tight">
                Order Escrow Room
              </h1>
              <OrderCopyButton orderNumber={order.order_number} />
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${statusConfig.colorClass}`}
              >
                <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{statusConfig.label}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              href="/dispute-policy"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text font-semibold transition-colors"
            >
              <span>Refund &amp; Dispute Policy</span>
            </Link>
            <a
              href={shareOrderWhatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Save Link</span>
            </a>
            <Link
              href={`/contact?order=${encodeURIComponent(order.id)}&reference=${encodeURIComponent(order.order_number)}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Track a Support Case</span>
            </Link>
            <a
              href={`https://wa.me/254105472373?text=${encodeURIComponent(
                `Hello eFootballMarket Escrow Desk, I need help with Order #${order.order_number} (${
                  order.listing?.title || "Squad"
                }, KES ${totalAmount.toLocaleString()}).`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Escrow Desk</span>
            </a>
          </div>
        </div>

        {/* Dedicated Mode Switcher: Escrow Room vs Full-Page Chat */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex rounded-xl bg-sx-subtle border border-sx-border p-1 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sx-green text-white shadow-sm">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Escrow &amp; Credentials</span>
            </span>
            <Link
              href={`/orders/${order.id}/chat`}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sx-ink hover:text-sx-green-text transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Open Dedicated Chat Page</span>
              {userMessages.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-sx-stone border border-sx-border text-sx-ink text-[10px] font-mono">
                  {userMessages.length}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>

      {/* Clear Stage Timeline: Who Acts, Deadline, Evidence & Next Step */}
      <section className="rounded-2xl bg-sx-subtle border border-sx-border p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {TIMELINE_STAGES.map((st) => {
            const active = st.idx === currentStageMeta.stepIndex;
            const done = st.idx < currentStageMeta.stepIndex;
            return (
              <div
                key={st.name}
                className={`px-3 py-2 rounded-lg border text-[11px] font-semibold text-center ${
                  active
                    ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                    : done
                    ? "bg-sx-canvas border-sx-border text-sx-ink"
                    : "bg-sx-stone border-sx-border text-sx-muted"
                }`}
              >
                {st.name}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
          <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
            <span className="text-[10px] font-mono uppercase text-sx-muted block">
              Current Stage &amp; Who Acts
            </span>
            <strong className="text-sx-ink block mt-0.5">
              {currentStageMeta.label} ({currentStageMeta.actor})
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
            <span className="text-[10px] font-mono uppercase text-sx-muted block">
              Deadline
            </span>
            <strong className="text-sx-ink block mt-0.5">
              {currentStageMeta.deadline}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
            <span className="text-[10px] font-mono uppercase text-sx-muted block">
              Evidence to Keep
            </span>
            <span className="text-sx-ink-soft block mt-0.5 leading-snug">
              {currentStageMeta.evidence}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border">
            <span className="text-[10px] font-mono uppercase text-sx-muted block">
              What Happens Next
            </span>
            <span className="text-sx-ink-soft block mt-0.5 leading-snug">
              {currentStageMeta.nextStep}
            </span>
          </div>
        </div>
      </section>

      {/* Spacious Layout: Main Escrow Controller (8 cols) + Clean Summary & Chat Launcher (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (8 cols): Uncluttered Escrow & Handover Controller */}
        <div className="lg:col-span-8 space-y-6">
          <OrderEscrowController
            order={order}
            currentUserId={user.id}
            isAdminOnly={isAdminOnly}
            viewerPhone={viewerPhone}
            paymentMeta={paymentMeta}
            deliveryMeta={deliveryMeta}
            recallClaim={recallClaim}
          />
        </div>

        {/* Right Column (4 cols): Dedicated Chat Launch Card + Squad Ledger */}
        <div className="lg:col-span-4 space-y-5">
          {/* 1. Dedicated Full-Page Chat Launcher Card */}
          <div className="rounded-2xl bg-sx-subtle border border-sx-border p-5 space-y-4 shadow-panel">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-sx-stone border border-sx-border-strong flex items-center justify-center font-bold text-sm text-sx-green-text shrink-0">
                  {counterpartyName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  {sellerStorefrontHref ? (
                    <Link
                      href={sellerStorefrontHref}
                      className="text-sm font-bold text-sx-ink hover:text-sx-green-text font-display truncate block transition-colors"
                    >
                      @{counterpartyName}
                    </Link>
                  ) : (
                    <p className="text-sm font-bold text-sx-ink font-display truncate">
                      @{counterpartyName}
                    </p>
                  )}
                  <span className="text-[11px] text-sx-muted block">
                    {isBuyer
                      ? "Seller · OTP & Handover Partner"
                      : "Buyer · 24h Inspection"}
                  </span>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[10.5px] font-bold shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Live Chat</span>
              </span>
            </div>

            {lastMessage && (
              <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-sx-muted block">
                  Latest Message ({userMessages.length} total)
                </span>
                <p className="text-xs text-sx-ink-soft line-clamp-2 leading-relaxed">
                  {lastMessage.content}
                </p>
              </div>
            )}

            <Link
              href={`/orders/${order.id}/chat`}
              className="w-full h-11 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Open Full-Page Order Chat</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <a
              href={`https://wa.me/254105472373?text=${encodeURIComponent(
                `Hello eFootballMarket Escrow Desk, please ping @${counterpartyName} to check our Order Chat (#${order.order_number}): ${orderUrl}/chat`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-9 rounded-xl bg-sx-canvas hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-sx-green-text" />
              <span>
                Ask Escrow Desk to Ping {isBuyer ? "Seller" : "Buyer"}
              </span>
            </a>

            <p className="text-[11px] text-sx-muted flex items-start gap-1.5 leading-relaxed">
              <Check className="w-3.5 h-3.5 text-sx-green-text shrink-0 mt-0.5" />
              <span>
                Chat opens on its own distraction-free page for easy Konami 2FA code copying.
              </span>
            </p>
          </div>

          {/* 2. Squad & Escrow Settlement Ledger */}
          <div className="rounded-2xl bg-sx-subtle border border-sx-border p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-sx-border pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-sx-muted">
                Squad &amp; Escrow Ledger
              </span>
              {order.listing && (
                <Link
                  href={`/listings/${order.listing.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-sx-green-text hover:underline inline-flex items-center gap-1"
                >
                  <span>Listing</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              )}
            </div>

            {order.listing && (
              <div className="space-y-3">
                <div className="relative w-full aspect-[16/10] rounded-xl overflow-hidden bg-sx-stone border border-sx-border">
                  {primaryImage ? (
                    <Image
                      src={primaryImage}
                      alt={order.listing.title}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sx-green-text">
                      <ShieldCheck className="w-7 h-7" />
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-sx-canvas border border-sx-border font-bold uppercase text-sx-ink">
                      {getPlatformLabel(order.listing.platform)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sx-green-tint border border-sx-green-border text-sx-green-text font-mono font-bold">
                      {order.listing.overall_team_strength} OVR
                    </span>
                    {(order.listing.coin_balance || 0) > 0 && (
                      <span className="px-2 py-0.5 rounded bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text font-mono font-semibold">
                        <Coins className="w-3 h-3 inline mr-1" />
                        {(order.listing.coin_balance || 0).toLocaleString()} Coins
                      </span>
                    )}
                    {(order.listing.epic_players_count || 0) > 0 && (
                      <span className="px-2 py-0.5 rounded bg-sx-canvas border border-sx-border text-sx-ink-soft font-semibold">
                        <Trophy className="w-3 h-3 inline mr-1 text-sx-green-text" />
                        {order.listing.epic_players_count} Epics
                      </span>
                    )}
                  </div>

                  <h2 className="text-sm sm:text-base font-bold text-sx-ink font-display leading-snug">
                    {order.listing.title}
                  </h2>

                  <p className="text-xs text-sx-muted">
                    {konamiStatusInfo?.label || "Konami ID Transfer"} ·{" "}
                    {formatCompactNumber(order.listing.gp_balance || 0)} GP
                  </p>

                  {/* Promised In-Game Verification Specs */}
                  {( (Array.isArray(order.listing.key_players_list) ? order.listing.key_players_list.length > 0 : Boolean(order.listing.key_players_list)) ||
                    order.listing.manager_name ||
                    order.listing.primary_playstyle) && (
                    <div className="p-3 rounded-xl bg-sx-canvas border border-sx-border space-y-1.5 text-[11px]">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-sx-muted block">
                        Promised In-Game Checklist
                      </span>
                      {order.listing.manager_name && (
                        <div className="flex justify-between gap-2">
                          <span className="text-sx-muted">Manager</span>
                          <span className="font-semibold text-sx-ink text-right">
                            {order.listing.manager_name}
                            {order.listing.primary_playstyle
                              ? ` (${order.listing.primary_playstyle})`
                              : ""}
                          </span>
                        </div>
                      )}
                      {(Array.isArray(order.listing.key_players_list)
                        ? order.listing.key_players_list.length > 0
                        : Boolean(order.listing.key_players_list)) && (
                        <div>
                          <span className="text-sx-muted block">Key Players</span>
                          <p className="text-sx-ink-soft font-medium leading-snug line-clamp-3 mt-0.5">
                            {Array.isArray(order.listing.key_players_list)
                              ? order.listing.key_players_list.slice(0, 8).join(", ")
                              : String(order.listing.key_players_list)}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl bg-sx-canvas border border-sx-border p-3.5 space-y-2 text-xs">
              <div className="flex justify-between text-sx-muted">
                <span>Till 1572931 Custody</span>
                <span className="font-mono font-semibold text-sx-ink">
                  {formatCurrency(totalAmount, order.currency)}
                </span>
              </div>

              {paymentMeta.mpesaReceiptRef && (
                <div className="flex justify-between text-sx-muted">
                  <span>M-Pesa Receipt</span>
                  <span className="font-mono font-bold text-sx-green-text">
                    {paymentMeta.mpesaReceiptRef}
                  </span>
                </div>
              )}

              {isBuyer ? (
                <>
                  <div className="flex justify-between text-sx-muted">
                    <span>Buyer Escrow Fee</span>
                    <span className="font-mono font-bold text-sx-green-text">
                      KES 0
                    </span>
                  </div>
                  <div className="pt-2 border-t border-sx-border flex justify-between items-baseline">
                    <span className="font-bold text-sx-ink">Total Paid</span>
                    <span className="text-base font-extrabold font-mono text-sx-green-text">
                      {formatCurrency(totalAmount, order.currency)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between text-sx-muted">
                    <span>Escrow Fee (5%)</span>
                    <span className="font-mono text-sx-muted">
                      - {formatCurrency(commissionFee, order.currency)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-sx-border flex justify-between items-baseline">
                    <span className="font-bold text-sx-ink">Net Payout</span>
                    <span className="text-base font-extrabold font-mono text-sx-green-text">
                      {formatCurrency(sellerNetAmount, order.currency)}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
