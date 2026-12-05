import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { mpesaClient } from "@/lib/mpesa/client";
import { VerifiedMpesaSettlement } from "@/lib/mpesa/types";
import { isProvenPreProviderFailure } from "@/lib/mpesa/orderPaymentSafety";
import {
  amountsMatch,
  isVerifiedSettlementClaim,
  normalizeMpesaReceiptNumber,
  normalizePositiveAmount,
} from "@/lib/mpesa/settlement";
import { dispatchAdminOrderAlert } from "@/lib/notifications/adminAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import {
  getClientIp,
  isValidUuid,
  sanitizeTransactionId,
} from "@/lib/security/guards";
import { PaymentService } from "@/services/paymentService";
import { revalidatePublicHomepageCache } from "@/lib/cache/publicHomepageCache";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, proxy-revalidate",
  "CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  Expires: "0",
};

const reconciliationRequired = (message: string) => NextResponse.json(
  { error: `${message} Do not pay again; contact the Escrow Desk with your order number and any receipt.` },
  { status: 503, headers: NO_CACHE_HEADERS }
);

async function getCompleteOrderPayments(client: ReturnType<typeof createAdminClient>, orderId: string) {
  // PostgREST pages at 1,000 rows by default. An exact count makes a truncated
  // read or an unknown error a refusal, never a false "no payment" verdict.
  const { data, count, error } = await client.from("payments")
    .select("*", { count: "exact" })
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  return error || !Array.isArray(data) || count !== data.length ? null : data;
}

function isFundedOrderStatus(status: unknown): boolean {
  return ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window",
    "completed", "disputed", "refund_pending", "refunded"].includes(String(status));
}

/**
 * GET /api/payments/status
 * Real-time polling endpoint to detect server-verified M-Pesa settlements.
 */
export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`pay_status_get:${ip}`, 90, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many status requests. Please wait a moment." },
        { status: 429, headers: NO_CACHE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const rawCheckoutId = searchParams.get("checkoutRequestId");
    const rawOrderId = searchParams.get("orderId");
    const forceCheck = searchParams.get("forceCheck") === "true";
    const checkoutRequestId = sanitizeTransactionId(rawCheckoutId);
    const orderId = isValidUuid(rawOrderId) ? rawOrderId.trim() : null;
    if (rawCheckoutId && rawCheckoutId.trim() !== checkoutRequestId) {
      return NextResponse.json({ error: "Invalid checkout request ID." },
        { status: 400, headers: NO_CACHE_HEADERS });
    }
    if (!checkoutRequestId && !orderId) {
      return NextResponse.json(
        { error: "Valid checkoutRequestId or orderId is required" },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const userClient = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    const authenticatedUser = authError ? null : user;
    if (!authenticatedUser && !checkoutRequestId) {
      return NextResponse.json(
        { error: "Authentication or checkoutRequestId required for status lookup" },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }
    // A non-service client might see only a subset of payments or receipts.
    // Global receipt uniqueness and complete order history require service role.
    if (!hasServiceRoleKey()) {
      return reconciliationRequired("Secure payment verification is unavailable.");
    }
    const admin = createAdminClient();

    let resolvedOrderId = orderId;
    let identifiedPaymentId: string | null = null;
    if (!resolvedOrderId && checkoutRequestId) {
      // Both fields are checked: in legacy data a checkout ID could collide
      // with another row's merchant ID. Never choose an arbitrary winner.
      const [byCheckout, byMerchant] = await Promise.all([
        admin.from("payments").select("id, order_id")
          .eq("checkout_request_id", checkoutRequestId).limit(2),
        admin.from("payments").select("id, order_id")
          .eq("merchant_request_id", checkoutRequestId).limit(2),
      ]);
      if (byCheckout.error || byMerchant.error || !Array.isArray(byCheckout.data) ||
          !Array.isArray(byMerchant.data)) {
        return reconciliationRequired("Payment request lookup failed.");
      }
      const matches = [...byCheckout.data, ...byMerchant.data]
        .filter((value, index, all) => all.findIndex((row) => row.id === value.id) === index);
      if (matches.length > 1) {
        return reconciliationRequired("The request ID resolves to multiple payment attempts.");
      }
      if (matches.length === 0) {
        return NextResponse.json({ error: "Payment request was not found. If you transferred, contact the Escrow Desk; do not pay again." },
          { status: 404, headers: NO_CACHE_HEADERS });
      }
      resolvedOrderId = matches[0].order_id;
      identifiedPaymentId = matches[0].id;
    }
    if (!isValidUuid(resolvedOrderId)) {
      return reconciliationRequired("The payment request has no verifiable order.");
    }

    const { data: order, error: orderError } = await admin.from("orders")
      .select("id, status, total_amount, order_number, listing_id, seller_id, buyer_id, order_type, swap_buyer_listing_id")
      .eq("id", resolvedOrderId).maybeSingle();
    if (orderError) return reconciliationRequired("Could not verify the order status.");
    if (!order) {
      return NextResponse.json({ error: "Payment order could not be found. Contact the Escrow Desk before paying." },
        { status: 404, headers: NO_CACHE_HEADERS });
    }
    if (authenticatedUser && order.buyer_id !== authenticatedUser.id &&
        order.seller_id !== authenticatedUser.id) {
      return NextResponse.json({ error: "Forbidden order status lookup" },
        { status: 403, headers: NO_CACHE_HEADERS });
    }
    if (order.order_type !== "purchase" || order.swap_buyer_listing_id) {
      return reconciliationRequired("Legacy swap top-ups need atomic dual-listing settlement review.");
    }

    const history = await getCompleteOrderPayments(admin, order.id);
    if (!history) return reconciliationRequired("Could not verify the complete payment history.");
    if (checkoutRequestId) {
      const matches = history.filter((p) => [p.checkout_request_id, p.merchant_request_id]
        .some((id) => id && String(id) === checkoutRequestId));
      if (matches.length > 1) {
        return reconciliationRequired("The request ID belongs to multiple payment attempts.");
      }
      if (matches.length !== 1 || (identifiedPaymentId && matches[0].id !== identifiedPaymentId)) {
        return NextResponse.json({ error: "Checkout ID does not belong to this order." },
          { status: 400, headers: NO_CACHE_HEADERS });
      }
    }
    const relevant = history.filter((p) => !isProvenPreProviderFailure(p));
    // Multiple real attempts can both settle (including an older "failed"
    // callback). Neither the newest row nor the first provider success proves
    // that a second transfer is absent. Leave all money and delivery decisions
    // to statement-backed reconciliation instead of selecting a winner.
    if (relevant.length > 1) {
      return reconciliationRequired("Multiple payment attempts need reconciliation.");
    }
    const payment = relevant[0] || null;

    if (payment?.status === "completed") {
      const receipt = normalizeMpesaReceiptNumber(payment.mpesa_receipt_number);
      const { data: claim, error: claimError } = receipt
        ? await admin.from("mpesa_settlement_receipts")
            .select("source, entity_id, provider, verification_method, transaction_id, amount")
            .eq("receipt_number", receipt).maybeSingle()
        : { data: null, error: true };
      if (!receipt || claimError || !isFundedOrderStatus(order.status) ||
          !isVerifiedSettlementClaim(claim, {
            source: "marketplace", entityId: payment.id,
            transactionIds: [payment.checkout_request_id, payment.merchant_request_id],
            amount: payment.amount,
          }) ||
          !amountsMatch(payment.amount, order.total_amount) ||
          !amountsMatch(claim?.amount, order.total_amount)) {
        return reconciliationRequired("Provider settlement record could not be confirmed.");
      }
      const ownsOrder = authenticatedUser &&
        (order.buyer_id === authenticatedUser.id || order.seller_id === authenticatedUser.id);
      return NextResponse.json({
        status: "completed",
        receiptNumber: ownsOrder ? receipt : `${receipt.slice(0, 3)}****${receipt.slice(-2)}`,
        resultCode: 0,
        resultDesc: "Provider-confirmed settlement recorded. See the Order Room for the current escrow or refund state.",
      }, { headers: NO_CACHE_HEADERS });
    }

    if (order.status !== "payment_pending" ||
        (payment && !["pending", "processing", "failed"].includes(payment.status))) {
      return reconciliationRequired("Order or payment state needs statement-backed review.");
    }
    const transactionId = payment?.checkout_request_id || payment?.merchant_request_id || "";
    const safeTransactionId = sanitizeTransactionId(transactionId);
    if (transactionId && safeTransactionId !== transactionId) {
      return reconciliationRequired("Stored provider transaction ID is invalid.");
    }
    if (payment && safeTransactionId && !safeTransactionId.startsWith("MANUAL-") &&
        mpesaClient.supportsIncomingStatusChecks() &&
        (forceCheck || ["pending", "processing"].includes(payment.status))) {
      const liveStatus = await mpesaClient.checkIncomingPaymentStatus(
        safeTransactionId, payment.merchant_request_id
      );
      if (liveStatus?.isSuccess) {
        const amount = normalizePositiveAmount(liveStatus.amount);
        const receipt = normalizeMpesaReceiptNumber(liveStatus.receiptNumber);
        if (!receipt || amount === null || !amountsMatch(amount, payment.amount) ||
            !amountsMatch(amount, order.total_amount)) {
          return reconciliationRequired("Provider reported a transfer without matching receipt and amount proof.");
        }
        const settlement: VerifiedMpesaSettlement = {
          provider: mpesaClient.getIncomingPaymentProvider(),
          verificationMethod: "provider_status_query",
          providerStatus: "completed",
          transactionId: safeTransactionId,
          checkoutRequestId: payment.checkout_request_id || undefined,
          merchantRequestId: payment.merchant_request_id || undefined,
          receiptNumber: receipt,
          amount,
          verifiedAt: new Date().toISOString(),
        };
        await new PaymentService(admin).markPaymentSuccessful(payment.id, settlement, liveStatus);
        revalidatePublicHomepageCache();
        return NextResponse.json({
          status: "completed",
          receiptNumber: authenticatedUser ? receipt : `${receipt.slice(0, 3)}****${receipt.slice(-2)}`,
          resultCode: 0,
          resultDesc: "Provider-confirmed payment was locked in escrow",
        }, { headers: NO_CACHE_HEADERS });
      }
    }

    return NextResponse.json({
      status: "pending",
      resultCode: 1032,
      resultDesc: "No provider-confirmed settlement yet. Check your Order Room and do not pay again while an earlier attempt is being reconciled.",
    }, { headers: NO_CACHE_HEADERS });
  } catch {
    console.error("Payment status check failed.");
    return reconciliationRequired("Payment status could not be checked.");
  }
}

/**
 * POST /api/payments/status
 * Zero-Trust M-Pesa Receipt Verification:
 * - Unlocks escrow IMMEDIATELY only when cryptographic/upstream gateway verification confirms settlement >= order total.
 * - For manual Buy Goods Till 1572931 transfers without an STK checkout reference, logs the receipt
 *   under `pending_verification` and alerts the Escrow Desk—NEVER unlocks escrow from an unverified string.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please log in to submit an M-Pesa receipt." },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    const rate = await checkRateLimit(`receipt_verify:${user.id}:${ip}`, 5, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many receipt verification attempts. Please wait 1 minute." },
        { status: 429, headers: NO_CACHE_HEADERS }
      );
    }

    const body = await req.json();
    const rawOrderId = body?.orderId;
    const rawReceipt = body?.receiptNumber;
    const rawCheckoutId = body?.checkoutRequestId;
    const checkoutRequestId = sanitizeTransactionId(rawCheckoutId);

    if (rawCheckoutId && (typeof rawCheckoutId !== "string" || rawCheckoutId.trim() !== checkoutRequestId)) {
      return NextResponse.json({ error: "Invalid checkout request ID." },
        { status: 400, headers: NO_CACHE_HEADERS });
    }
    if (!isValidUuid(rawOrderId) || !rawReceipt) {
      return NextResponse.json(
        { error: "Valid Order ID and M-Pesa receipt code are required." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const orderId = rawOrderId.trim();
    const cleanReceipt = String(rawReceipt).trim().toUpperCase();

    if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{10}$/.test(cleanReceipt)) {
      return NextResponse.json(
        { error: "Enter a valid 10-character Safaricom M-Pesa receipt code (letters and digits, e.g. UJI9EA6SM1)." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    if (!hasServiceRoleKey()) {
      return reconciliationRequired("Secure receipt verification is unavailable.");
    }
    const primaryClient = createAdminClient();

    // 1. Fetch order and verify ownership
    const { data: order, error: orderErr } = await primaryClient
      .from("orders")
      .select("*, listing:listings!listing_id(id, title)")
      .eq("id", orderId)
      .single();

    if (orderErr) return reconciliationRequired("Could not verify the original order.");
    if (!order) {
      return NextResponse.json({ error: "Order not found. If you transferred, contact the Escrow Desk; do not pay again." },
        { status: 404, headers: NO_CACHE_HEADERS });
    }

    if (order.buyer_id !== user.id) {
      return NextResponse.json(
        { error: "Unauthorized order verification." },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }
    if (order.order_type !== "purchase" || order.swap_buyer_listing_id) {
      return reconciliationRequired("Legacy swap top-ups need atomic dual-listing settlement review. No receipt claim was changed.");
    }

    const expectedAmount = normalizePositiveAmount(order.total_amount);
    if (expectedAmount === null || String(order.currency).toUpperCase() !== "KES") {
      return reconciliationRequired("Order amount or currency could not be verified.");
    }

    // 2. Check if receipt is already tied to another order
    const { data: existingByReceipt, error: receiptLookupError } = await primaryClient
      .from("payments")
      .select("*")
      .eq("mpesa_receipt_number", cleanReceipt)
      .maybeSingle();

    if (receiptLookupError) {
      return reconciliationRequired("Could not verify whether this receipt was already used. No payment status was changed.");
    }
    const history = await getCompleteOrderPayments(primaryClient, orderId);
    if (!history) {
      return reconciliationRequired("Could not verify this order's complete payment history. No receipt claim was created.");
    }
    const relevant = history.filter((p) => !isProvenPreProviderFailure(p));
    if (relevant.length > 1) {
      return reconciliationRequired("Multiple payment attempts need reconciliation. No receipt claim was changed.");
    }
    if (existingByReceipt && existingByReceipt.order_id !== orderId) {
      return NextResponse.json(
        { error: "This M-Pesa receipt code is already registered to another order." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    // 3. Check if webhook ALREADY verified this exact payment in DB
    if (
      existingByReceipt &&
      existingByReceipt.order_id === orderId &&
      existingByReceipt.status === "completed" &&
      amountsMatch(existingByReceipt.amount, expectedAmount)
    ) {
      if (!isFundedOrderStatus(order.status) ||
          relevant[0]?.id !== existingByReceipt.id ||
          relevant[0]?.status !== "completed" ||
          normalizeMpesaReceiptNumber(relevant[0]?.mpesa_receipt_number) !== cleanReceipt) {
        return reconciliationRequired("Payment and order settlement records disagree.");
      }
      const { data: receiptClaim, error: receiptClaimError } = await primaryClient
        .from("mpesa_settlement_receipts")
        .select("source, entity_id, provider, verification_method, transaction_id, amount")
        .eq("receipt_number", cleanReceipt)
        .maybeSingle();

      if (
        receiptClaimError ||
        !isVerifiedSettlementClaim(receiptClaim, {
          source: "marketplace",
          entityId: existingByReceipt.id,
          transactionIds: [
            existingByReceipt.checkout_request_id,
            existingByReceipt.merchant_request_id,
          ],
          amount: expectedAmount,
        })
      ) {
        return NextResponse.json(
          { error: "Provider settlement record could not be confirmed." },
          { status: 503, headers: NO_CACHE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          success: true,
          status: "completed",
          receiptNumber: cleanReceipt,
          message: "This receipt is provider-confirmed for this order. Check the Order Room for its current escrow or refund state.",
        },
        { headers: NO_CACHE_HEADERS }
      );
    }

    if (existingByReceipt) {
      return reconciliationRequired("Receipt already appears in a non-verified payment record; no claim was changed.");
    }
    if (order.status !== "payment_pending") {
      return NextResponse.json({ error: "Order is not awaiting payment; submitted receipt was not applied. Contact the Escrow Desk if you transferred." },
        { status: 409, headers: NO_CACHE_HEADERS });
    }

    // A single relevant attempt can be matched by provider ID; multiple
    // attempts require a human to reconcile ALL possible transfers. A proven
    // pre-provider failure is not a transfer, and cannot hide an older one.
    const existingOrderPayment = relevant[0] || null;
    if (existingOrderPayment && !["pending", "processing", "failed"].includes(existingOrderPayment.status)) {
      return reconciliationRequired("This payment record cannot accept an unverified receipt claim.");
    }
    const storedOrderTransactionIds = [
      existingOrderPayment?.checkout_request_id, existingOrderPayment?.merchant_request_id,
    ].filter(Boolean).map((id: string) => String(id));
    if (checkoutRequestId && !storedOrderTransactionIds.includes(checkoutRequestId)) {
      return NextResponse.json({ error: "Checkout ID does not belong to this order. Contact the Escrow Desk if you transferred." },
        { status: 400, headers: NO_CACHE_HEADERS });
    }
    const transactionId = existingOrderPayment?.checkout_request_id ||
      existingOrderPayment?.merchant_request_id || "";
    const transId = sanitizeTransactionId(transactionId);
    if (transactionId && transactionId !== transId) {
      return reconciliationRequired("Stored provider transaction ID is invalid.");
    }

    // Provider-confirmed success is the ONLY automatic settlement path. A
    // verified different receipt/amount is a discrepancy, not a reason to
    // replace a buyer claim or mark the order paid under a guessed code.
    if (transId && !transId.startsWith("MANUAL-") && existingOrderPayment &&
        mpesaClient.supportsIncomingStatusChecks()) {
      const liveStatus = await mpesaClient.checkIncomingPaymentStatus(
        transId, existingOrderPayment.merchant_request_id
      );
      if (liveStatus?.isSuccess) {
        const liveReceipt = normalizeMpesaReceiptNumber(liveStatus.receiptNumber);
        const liveAmount = normalizePositiveAmount(liveStatus.amount);
        if (!liveReceipt || liveAmount === null ||
            !amountsMatch(existingOrderPayment.amount, expectedAmount) ||
            !amountsMatch(liveAmount, expectedAmount)) {
          return reconciliationRequired("Provider reported a transfer without matching receipt and amount proof.");
        }
        if (liveReceipt !== cleanReceipt) {
          return reconciliationRequired("The provider confirms a different receipt for this payment attempt. No claim was changed.");
        }
        const settlement: VerifiedMpesaSettlement = {
          provider: mpesaClient.getIncomingPaymentProvider(),
          verificationMethod: "provider_status_query",
          providerStatus: "completed",
          transactionId: transId,
          checkoutRequestId: existingOrderPayment.checkout_request_id || undefined,
          merchantRequestId: existingOrderPayment.merchant_request_id || undefined,
          receiptNumber: liveReceipt,
          amount: liveAmount,
          verifiedAt: new Date().toISOString(),
        };
        await new PaymentService(primaryClient).markPaymentSuccessful(
          existingOrderPayment.id, settlement, liveStatus
        );
        revalidatePublicHomepageCache();
        return NextResponse.json({
          success: true,
          status: "completed",
          receiptNumber: liveReceipt,
          message: "Payment verified upstream and locked in escrow.",
        }, { headers: NO_CACHE_HEADERS });
      }
    }

    // 5. An unverified receipt is a claim, NEVER an escrow unlock. Preserve
    // the first buyer submission and provider callback metadata. Conditional
    // writes avoid overwriting a concurrent claim or completed settlement.
    const now = new Date().toISOString();
    if (existingOrderPayment) {
      const raw = existingOrderPayment.raw_callback;
      if (raw !== null && raw !== undefined &&
          (typeof raw !== "object" || Array.isArray(raw))) {
        return reconciliationRequired("Stored provider evidence cannot be safely updated.");
      }
      const priorClaim = raw?.buyer_submitted_receipt;
      if (priorClaim) {
        if (existingOrderPayment.status !== "pending") {
          return reconciliationRequired("A prior receipt claim and provider state need manual review.");
        }
        if (priorClaim !== cleanReceipt) {
          return NextResponse.json({ error: "A different receipt claim is already under review for this order. Contact the Escrow Desk; do not pay again." },
            { status: 409, headers: NO_CACHE_HEADERS });
        }
        return NextResponse.json({
          success: true, status: "pending_verification", receiptNumber: cleanReceipt,
          message: "This receipt is already recorded as an unverified claim. Wait for Escrow Desk reconciliation; do not pay again.",
        }, { status: 202, headers: NO_CACHE_HEADERS });
      }
      if (existingOrderPayment.status !== "pending" ||
          (raw && (raw.verification_state !== "manual_till_instructions_issued" ||
            Object.keys(raw).some((key) => !["verification_state", "instructions_issued_at"].includes(key))))) {
        return reconciliationRequired("Provider callback or payment state needs review; no receipt claim was changed.");
      }
      let claimUpdate = primaryClient.from("payments").update({
        raw_callback: {
          ...(raw || {}),
          buyer_submitted_receipt: cleanReceipt,
          submitted_by: user.id,
          submitted_at: now,
          verification_state: "awaiting_statement_reconciliation",
        },
      }).eq("id", existingOrderPayment.id).eq("order_id", orderId).eq("status", "pending");
      claimUpdate = raw
        ? claimUpdate.eq("raw_callback->>verification_state", "manual_till_instructions_issued")
          .is("raw_callback->>buyer_submitted_receipt", null)
        : claimUpdate.is("raw_callback", null);
      const { data: updated, error: claimUpdateError } = await claimUpdate.select("id").maybeSingle();
      if (claimUpdateError || !updated) {
        return reconciliationRequired("Receipt claim could not be saved without overwriting another payment event. No payment status was changed.");
      }
    } else {
      const { data: inserted, error: claimInsertError } = await primaryClient.from("payments").insert({
        order_id: orderId,
        payment_method: "mpesa",
        phone_number: user.phone || "254700000000",
        amount: expectedAmount,
        currency: order.currency || "KES",
        merchant_request_id: `MANUAL-CLAIM-${order.order_number}`,
        checkout_request_id: `MANUAL-CLAIM-${order.order_number}`,
        status: "pending",
        raw_callback: {
          buyer_submitted_receipt: cleanReceipt,
          submitted_by: user.id,
          submitted_at: now,
          verification_state: "awaiting_statement_reconciliation",
        },
      }).select("id").maybeSingle();
      if (claimInsertError || !inserted) {
        return reconciliationRequired("Receipt claim could not be created on the original protected order. No payment status was changed.");
      }
    }

    dispatchAdminOrderAlert({
      orderId,
      orderNumber: order.order_number,
      listingTitle: order.listing?.title || "Squad",
      details: "Buyer submitted a receipt claim. It is unverified; wait for provider confirmation before treating it as paid.",
      amount: expectedAmount,
      currency: order.currency || "KES",
      buyerPhone: user.phone || "",
      receiptNumber: cleanReceipt,
      eventType: "PAYMENT_SUBMITTED",
    }).catch((err) => console.warn("Manual receipt admin alert error:", err));

    return NextResponse.json(
      {
        success: true,
        status: "pending_verification",
        receiptNumber: cleanReceipt,
        message:
          "Receipt claim recorded. The receipt text alone cannot unlock escrow; settlement remains pending until the provider confirms the matching transaction and amount.",
      },
      { status: 202, headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("Manual receipt verification error:", error);
    return NextResponse.json(
      { error: "Failed to process M-Pesa receipt submission." },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
