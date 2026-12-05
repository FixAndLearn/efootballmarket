import { mpesaClient } from "@/lib/mpesa/client";
import { AnyCallbackBody, VerifiedMpesaSettlement } from "@/lib/mpesa/types";
import { isProvenPreProviderFailure } from "@/lib/mpesa/orderPaymentSafety";
import {
  PaymentRetryableError,
  PaymentReconciliationError,
  tagRetrySafeProviderError,
} from "@/lib/mpesa/checkoutErrors";
import {
  amountsMatch,
  isValidSettlementEvidence,
  normalizeMpesaReceiptNumber,
  normalizePositiveAmount,
} from "@/lib/mpesa/settlement";
import { dispatchAdminOrderAlert } from "@/lib/notifications/adminAlert";
import { sendEscrowPaymentReceivedEmail } from "@/lib/notifications/emailAlert";
import { sendBuyerPaymentSecuredWhatsApp, sendSellerDeliverCredentialsWhatsApp } from "@/lib/whatsapp/notifications";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  releaseIdempotencyKey,
} from "@/lib/security/rateLimiter";
import { SupabaseClient } from "@supabase/supabase-js";

export class PaymentService {
  constructor(private supabase: SupabaseClient) {}

  /**
   * Initiates STK push for an order.
   */
  async initiateOrderPayment(
    orderId: string,
    rawPhoneNumber: string,
    onStkPushRequestStart?: () => void,
    freshlyCreatedOrder = false
  ): Promise<{ checkoutRequestId: string; customerMessage: string }> {
    const { data: order, error: orderError } = await this.supabase
      .from("orders")
      // orders has two FKs to listings (listing_id and swap_buyer_listing_id);
      // an unhinted embed is ambiguous and PostgREST errors, which surfaced as
      // "Order not found" for an order that exists and blocked every STK prompt.
      .select("*, listing:listings!listing_id(title)")
      .eq("id", orderId)
      .single();

    if (orderError || !order) {
      throw new PaymentRetryableError("Order not found. Please refresh and try again.", "ORDER_NOT_FOUND");
    }

    if (order.status !== "payment_pending") {
      throw new PaymentReconciliationError(
        "This order is no longer awaiting payment. Open your Order Room to see its current status.",
        "ORDER_NOT_PENDING"
      );
    }
    if (order.order_type !== "purchase" || order.swap_buyer_listing_id) {
      throw new PaymentReconciliationError(
        "Swap top-ups are paused until both listings and release terms can be locked atomically. No payment was started.",
        "SWAP_PAUSED"
      );
    }

    const normalizedPhone = mpesaClient.normalizePhoneNumber(rawPhoneNumber);
    if (!/^254[17]\d{8}$/.test(normalizedPhone)) {
      throw new PaymentRetryableError("A valid Kenyan M-Pesa phone number is required.", "INVALID_PHONE");
    }
    const amount = normalizePositiveAmount(order.total_amount);
    if (amount === null) {
      throw new PaymentReconciliationError(
        "This order's total could not be verified. No payment was started; contact the Escrow Desk.",
        "INVALID_AMOUNT"
      );
    }

    // A distributed order-level claim serializes calls across both checkout
    // routes and ignores caller-chosen idempotency-key variations.
    const paymentLockKey = `order-payment:${orderId}`;
    const paymentLock = await claimIdempotencyKey<{
      checkoutRequestId: string;
      customerMessage: string;
    }>(paymentLockKey, 300000, 300000);
    if (paymentLock.status === "cached") return paymentLock.response;
    if (paymentLock.status === "in_progress") {
      throw new PaymentRetryableError(
        "A payment request is already processing for this order. Please wait a moment and try again.",
        "PAYMENT_IN_PROGRESS"
      );
    }

    let providerRequestStarted = false;
    try {
      // Re-check after taking the shared order-payment lock. A buyer may have
      // cancelled an unpaid order while this request was waiting to start.
      const { data: latestOrder, error: latestOrderError } = await this.supabase
        .from("orders")
        .select("status")
        .eq("id", orderId)
        .maybeSingle();
      if (latestOrderError || !latestOrder) {
        throw new PaymentRetryableError(
          "Could not verify this order right now. No payment was started; please try again.",
          "ORDER_RECHECK_FAILED"
        );
      }
      if (latestOrder.status !== "payment_pending") {
        throw new PaymentReconciliationError(
          "This order is no longer awaiting payment. Open your Order Room to see its current status.",
          "ORDER_NOT_PENDING"
        );
      }

      // A recent LIMIT 1 on pending payments can miss an earlier provider
      // request that was marked failed but can still settle late. Inspect the
      // COMPLETE order history before issuing a second prompt. Even an old
      // failed callback with a provider ID needs independent reconciliation.
      const { data: paymentHistory, error: historyError, count: historyCount } = await this.supabase
        .from("payments")
        .select("id, checkout_request_id, merchant_request_id, status, result_desc, raw_callback", { count: "exact" })
        .eq("order_id", orderId);
      if (historyError || !Array.isArray(paymentHistory) || historyCount !== paymentHistory.length) {
        throw new PaymentReconciliationError(
          "Could not verify the complete payment history. No new prompt was started; contact the Escrow Desk.",
          "HISTORY_UNAVAILABLE"
        );
      }
      const activePayments = paymentHistory.filter((p) =>
        p.status === "pending" || p.status === "processing"
      );
      if (activePayments.length > 1) {
        providerRequestStarted = true;
        onStkPushRequestStart?.();
        throw new PaymentReconciliationError(
          "Multiple payment attempts need Escrow Desk reconciliation before retrying.",
          "MULTIPLE_ACTIVE"
        );
      }
      if (activePayments.length === 1) {
        if (paymentHistory.some((p) => p !== activePayments[0] &&
            !isProvenPreProviderFailure(p))) {
          providerRequestStarted = true;
          onStkPushRequestStart?.();
          throw new PaymentReconciliationError(
            "Another payment attempt may still settle. Reconcile every attempt with the Escrow Desk before responding to a prompt.",
            "AMBIGUOUS_HISTORY"
          );
        }
        const existingCheckoutId = String(activePayments[0].checkout_request_id || "");
        if (existingCheckoutId && !String(existingCheckoutId).startsWith("MANUAL-")) {
          const existingResponse = {
            checkoutRequestId: existingCheckoutId,
            customerMessage: "A payment prompt is already pending for this order. Do not pay twice.",
          };
          await completeIdempotencyKey(paymentLockKey, paymentLock.ownerToken, existingResponse, 300000);
          return existingResponse;
        }
        // A Manual Till intent or a provider request with an unknown outcome
        // cannot be safely replaced with a fresh STK request.
        providerRequestStarted = true;
        onStkPushRequestStart?.();
        throw new PaymentReconciliationError(
          "A payment attempt is still being reconciled for this order. Contact support before retrying.",
          "ACTIVE_ATTEMPT"
        );
      }
      if (paymentHistory.some((p) => !isProvenPreProviderFailure(p))) {
        providerRequestStarted = true;
        onStkPushRequestStart?.();
        throw new PaymentReconciliationError(
          "An earlier payment might still settle. Reconcile it with the Escrow Desk before starting another prompt.",
          "PRIOR_MAY_SETTLE"
        );
      }
      // A LEGACY (pre-v2) order could have displayed Manual Till details in the
      // old checkout without ever saving a payment row, so it stays on the Desk
      // queue. An atomic v2 order never does: its Manual Till flow always records
      // a durable intent first, and the complete-history checks above already
      // refuse any in-flight, ambiguous or receipted attempt. A v2 order whose
      // history is clean (zero attempts or only proven pre-provider failures) may
      // therefore start its first provider request even when it is resumed.
      if (!freshlyCreatedOrder && order.checkout_protocol_version !== 2) {
        providerRequestStarted = true;
        onStkPushRequestStart?.();
        throw new PaymentReconciliationError(
          "This legacy order may have shown Manual Till details. Reconcile it with the Escrow Desk before requesting an STK prompt.",
          "LEGACY_ORDER"
        );
      }

      // Create a durable ledger intent BEFORE contacting M-Pesa. A provider call
      // must never be started if the internal payment row cannot be saved.
      const { data: paymentIntent, error: intentError } = await this.supabase
        .from("payments")
        .insert({
          order_id: orderId,
          payment_method: "mpesa",
          phone_number: normalizedPhone,
          amount,
          currency: order.currency || "KES",
          status: "pending",
        })
        .select("id")
        .single();
      if (intentError || !paymentIntent) {
        // The DB guard's reason (e.g. a reservation mismatch or an earlier
        // attempt that may still settle) is safe to log and is the exact signal
        // an operator needs when no intent row appears for a checkout.
        console.error(
          "[stk-init] intent insert failed order=%s reason=%s",
          orderId,
          mpesaClient.sanitizeProviderError(String(intentError?.message || "no row returned"))
        );
        throw new PaymentRetryableError(
          "Could not create a secure payment record. No payment was started; please try again.",
          "INTENT_NOT_SAVED"
        );
      }

      let response: Awaited<ReturnType<typeof mpesaClient.initiateStkPush>>;
      try {
        response = await mpesaClient.initiateStkPush(
          {
            phoneNumber: normalizedPhone,
            amount,
            orderNumber: order.order_number,
            description: `Payment for ${order.listing?.title || "eFootball Account"}`,
          },
          () => {
            providerRequestStarted = true;
            onStkPushRequestStart?.();
          }
        );
      } catch (providerError) {
        // If no provider request was sent (for example, missing credentials),
        // the intent is safely terminal. If a network request began, keep the
        // row pending for reconciliation because acceptance may be ambiguous.
        if (!providerRequestStarted) {
          await this.supabase
            .from("payments")
            .update({ status: "failed", result_desc: "Provider request was not started." })
            .eq("id", paymentIntent.id)
            .eq("status", "pending");
          // No request reached the provider, so the intent is a proven
          // pre-provider failure and a retry is safe. Keep the original message
          // for the operator-facing stkpush route, but tag it retry-safe.
          tagRetrySafeProviderError(providerError);
        }
        // Record the sanitized provider reason and whether the request actually
        // left the building. A Paywave rejection ("initiator information is
        // invalid", an HTTP fault, a timeout) was previously invisible on the
        // direct-checkout path, so a prompt that never arrived could not be
        // diagnosed. Never log credentials: sanitizeProviderError redacts them.
        console.error(
          "[stk-init] provider leg failed order=%s started=%s reason=%s",
          orderId,
          providerRequestStarted ? "yes" : "no",
          mpesaClient.sanitizeProviderError(String((providerError as Error)?.message || providerError))
        );
        throw providerError;
      }

      if (
        response.ResponseCode !== "0" ||
        !response.CheckoutRequestID ||
        !response.MerchantRequestID
      ) {
        throw new PaymentReconciliationError(
          "Payment provider did not return valid transaction IDs. The pending intent was retained for reconciliation.",
          "PROVIDER_RESPONSE_INVALID"
        );
      }

      const { data: linkedPayment, error: linkError } = await this.supabase
        .from("payments")
        .update({
          merchant_request_id: response.MerchantRequestID,
          checkout_request_id: response.CheckoutRequestID,
          status: "pending",
        })
        .eq("id", paymentIntent.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (linkError || !linkedPayment) {
        console.error("Provider transaction could not be linked to payment intent:", linkError?.message || "no row updated");
        throw new PaymentReconciliationError(
          "The payment prompt may have started, but its ledger link could not be confirmed. Contact support before retrying.",
          "PROVIDER_LINK_FAILED"
        );
      }

      const paymentResponse = {
        checkoutRequestId: response.CheckoutRequestID,
        customerMessage: response.CustomerMessage,
      };
      await completeIdempotencyKey(paymentLockKey, paymentLock.ownerToken, paymentResponse, 300000);
      return paymentResponse;
    } catch (error) {
      if (!providerRequestStarted) {
        try {
          await releaseIdempotencyKey(paymentLockKey, paymentLock.ownerToken);
        } catch {
          console.warn("Could not release an order payment lock before provider initiation.");
        }
      }
      throw error;
    }
  }

  /**
   * Securely marks a payment, order, escrow account, and listing as confirmed.
   */
  async markPaymentSuccessful(
    paymentId: string,
    settlement: VerifiedMpesaSettlement,
    rawCallback: unknown
  ): Promise<void> {
    const receiptNumber = normalizeMpesaReceiptNumber(settlement?.receiptNumber);
    const amount = normalizePositiveAmount(settlement?.amount);
    const transactionId = String(settlement?.transactionId || '').trim();
    const strictId = (value?: string | null) => {
      const raw = String(value || '').trim();
      const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      return raw && raw === safe ? safe : '';
    };
    const safeTransaction = strictId(transactionId);
    const safeCheckout = strictId(settlement?.checkoutRequestId);
    const safeMerchant = strictId(settlement?.merchantRequestId);

    if (
      !receiptNumber ||
      amount === null ||
      !safeTransaction ||
      (!safeCheckout && !safeMerchant) ||
      !isValidSettlementEvidence(
        settlement?.provider,
        settlement?.verificationMethod
      ) ||
      settlement?.providerStatus !== 'completed' ||
      !Number.isFinite(Date.parse(settlement?.verifiedAt || ''))
    ) {
      throw new Error('Provider-confirmed settlement proof is incomplete.');
    }

    const { data: payment, error: paymentError } = await this.supabase
      .from('payments')
      .select('*, order:orders(*, listing:listings!listing_id(title))')
      .eq('id', paymentId)
      .maybeSingle();

    if (paymentError || !payment) {
      throw new Error('Matching payment record was not found.');
    }

    const order = Array.isArray(payment.order) ? payment.order[0] : payment.order;
    if (order?.order_type !== "purchase" || order.swap_buyer_listing_id) {
      throw new Error("Swap settlement is paused until both listings can be locked atomically. Reconcile the provider transfer with the Escrow Desk.");
    }
    // A late callback can settle an older failed attempt while a newer STK
    // prompt is still in flight. Never pick the first payment as the winner:
    // investigate all possible transfers before changing the order or listing.
    const { data: history, count: historyCount, error: historyError } = await this.supabase
      .from("payments")
      .select("id, status, checkout_request_id, merchant_request_id, result_desc, raw_callback", { count: "exact" })
      .eq("order_id", payment.order_id);
    if (historyError || !Array.isArray(history) || historyCount !== history.length ||
        history.filter((attempt) => !isProvenPreProviderFailure(attempt)).length !== 1 ||
        !history.some((attempt) => attempt.id === paymentId)) {
      throw new Error("The complete payment history has conflicting or unreadable attempts. Reconcile it with the Escrow Desk before settlement.");
    }
    const paymentAmount = normalizePositiveAmount(payment.amount);
    const orderAmount = normalizePositiveAmount(order?.total_amount);
    const storedCheckout = String(payment.checkout_request_id || '');
    const storedMerchant = String(payment.merchant_request_id || '');
    const storedIds = [storedCheckout, storedMerchant].filter(Boolean);

    if (
      paymentAmount === null ||
      orderAmount === null ||
      !amountsMatch(amount, paymentAmount) ||
      !amountsMatch(amount, orderAmount) ||
      !storedIds.includes(safeTransaction) ||
      (safeCheckout && storedCheckout !== safeCheckout) ||
      (safeMerchant && storedMerchant !== safeMerchant)
    ) {
      throw new Error('Provider settlement does not match the stored order ledger.');
    }

    // The database function atomically claims the global M-Pesa receipt and
    // updates payment, order, escrow, listing, and seller balance. There is no
    // non-atomic application fallback if that function is unavailable.
    const { data: settlementResult, error: settlementError } = await this.supabase.rpc(
      'settle_mpesa_marketplace_payment',
      {
        p_payment_id: paymentId,
        p_receipt_number: receiptNumber,
        p_amount: amount,
        p_provider: settlement.provider,
        p_verification_method: settlement.verificationMethod,
        p_transaction_id: safeTransaction,
        p_verified_at: settlement.verifiedAt,
        p_raw_callback: rawCallback ?? {},
      }
    );

    if (settlementError || settlementResult?.success !== true) {
      throw new Error('Could not atomically apply the provider-confirmed settlement.');
    }
    if (settlementResult.already_settled === true) return;

    const now = new Date().toISOString();
    if (payment.order_id) {
      dispatchAdminOrderAlert({
        orderId: payment.order_id,
        orderNumber: payment.order?.order_number || `ORD-${paymentId.slice(0, 8)}`,
        listingTitle: payment.order?.listing?.title || 'eFootball squad listing',
        amount,
        currency: payment.currency || 'KES',
        buyerPhone: payment.phone_number || '',
        receiptNumber,
        eventType: 'PAYMENT_RECEIVED',
      }).catch(() => console.error('Admin order alert failed.'));

      if (payment.phone_number) {
        sendBuyerPaymentSecuredWhatsApp(
          payment.phone_number,
          payment.order?.order_number || `ORD-${paymentId.slice(0, 8)}`,
          amount,
          payment.order?.listing?.title || 'eFootball squad listing',
          payment.order_id
        ).catch(() => console.warn('Buyer payment WhatsApp notification failed.'));
      }

      // Notify the seller only after the provider-confirmed settlement has
      // been atomically recorded. This alert does not initiate a payout.
      const settledOrder = Array.isArray(payment.order) ? payment.order[0] : payment.order;
      const sellerId = settledOrder?.seller_id;
      if (sellerId) {
        try {
          const { data: seller, error: sellerLookupError } = await this.supabase
            .from("profiles")
            .select("email, first_name, username")
            .eq("id", sellerId)
            .maybeSingle();

          if (sellerLookupError) {
            console.warn("Seller payment notification lookup failed:", sellerLookupError.message);
          } else if (seller) {
            const listing = Array.isArray(settledOrder?.listing)
              ? settledOrder.listing[0]
              : settledOrder?.listing;
            const sellerName = seller.first_name || seller.username || "Seller";
            const orderNumber = settledOrder?.order_number || `ORD-${paymentId.slice(0, 8)}`;
            const paymentTitle = listing?.title || "eFootball squad listing";

            void (async () => {
              const { error } = await this.supabase.from("notifications").insert({
                recipient_id: sellerId,
                type: "payment_received",
                title: "Marketplace payment secured in escrow",
                message: `Provider-confirmed payment of KES ${amount.toLocaleString()} was secured for order #${orderNumber}. Please deliver the account through your Seller Hub. This notice does not mean funds were paid out.`,
                action_url: `/orders/${payment.order_id}`,
                is_read: false,
              });
              if (error) console.warn("Seller payment in-app notice failed:", error.message);
            })().catch(() => console.warn("Seller payment in-app notice failed."));

            if (seller.email) {
              void sendEscrowPaymentReceivedEmail({
                sellerEmail: seller.email,
                sellerName,
                buyerName: "A marketplace buyer",
                orderId: payment.order_id,
                amount,
                squadTitle: paymentTitle,
              }).catch(() => console.warn("Seller escrow payment email failed."));
            }
          }
        } catch {
          console.warn("Seller payment notification dispatch failed.");
        }
      }
    }
  }

  /**
   * Applies a callback only when the caller has already obtained provider
   * settlement proof. Raw webhook bodies are never sufficient by themselves.
   */
  async processCallback(
    body: AnyCallbackBody | any,
    settlement: VerifiedMpesaSettlement
  ): Promise<void> {
    const parsed = mpesaClient.parseCallback(body);
    if (
      !parsed.isSuccess ||
      mpesaClient.getCallbackProvider(body) !== settlement?.provider
    ) {
      throw new Error("Callback provider or status does not match settlement proof.");
    }

    const receiptNumber = normalizeMpesaReceiptNumber(settlement?.receiptNumber);
    const amount = normalizePositiveAmount(settlement?.amount);
    const transactionId = String(settlement?.transactionId || "").trim();
    const checkoutRequestId = String(settlement?.checkoutRequestId || "").trim();
    const merchantRequestId = String(settlement?.merchantRequestId || "").trim();
    if (
      !receiptNumber ||
      amount === null ||
      !transactionId ||
      (!checkoutRequestId && !merchantRequestId) ||
      !isValidSettlementEvidence(
        settlement?.provider,
        settlement?.verificationMethod
      ) ||
      settlement?.providerStatus !== "completed" ||
      !Number.isFinite(Date.parse(settlement?.verifiedAt || ""))
    ) {
      throw new Error("Provider settlement proof is incomplete.");
    }

    const strictId = (value: string) => {
      const safe = value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
      return value === safe ? safe : "";
    };
    const callbackCheckout = strictId(String(parsed.checkoutRequestId || "").trim());
    const callbackMerchant = strictId(String(parsed.merchantRequestId || "").trim());
    const safeCheckout = strictId(checkoutRequestId);
    const safeMerchant = strictId(merchantRequestId);
    const safeTransaction = strictId(transactionId);
    if (
      !safeTransaction ||
      (callbackCheckout && callbackCheckout !== safeCheckout) ||
      (callbackMerchant && callbackMerchant !== safeMerchant) ||
      ![safeCheckout, safeMerchant].filter(Boolean).includes(safeTransaction)
    ) {
      throw new Error("Callback transaction IDs do not match provider settlement proof.");
    }

    const callbackReceipt = parsed.receiptNumber
      ? normalizeMpesaReceiptNumber(parsed.receiptNumber)
      : null;
    if (
      settlement.provider === "safaricom" &&
      (!callbackReceipt || parsed.amount === undefined)
    ) {
      throw new Error("Safaricom callback is missing its receipt or amount metadata.");
    }
    if (parsed.receiptNumber && callbackReceipt !== receiptNumber) {
      throw new Error("Callback receipt does not match provider settlement proof.");
    }
    if (parsed.amount !== undefined && !amountsMatch(parsed.amount, amount)) {
      throw new Error("Callback amount does not match provider settlement proof.");
    }

    let byCheckout: any = null;
    let byMerchant: any = null;
    if (safeCheckout) {
      const { data, error } = await this.supabase
        .from("payments")
        .select("id, amount, status, checkout_request_id, merchant_request_id")
        .eq("checkout_request_id", safeCheckout)
        .maybeSingle();
      if (error) throw new Error("Could not resolve payment by checkout ID.");
      byCheckout = data;
    }
    if (safeMerchant) {
      const { data, error } = await this.supabase
        .from("payments")
        .select("id, amount, status, checkout_request_id, merchant_request_id")
        .eq("merchant_request_id", safeMerchant)
        .maybeSingle();
      if (error) throw new Error("Could not resolve payment by merchant ID.");
      byMerchant = data;
    }
    if (byCheckout && byMerchant && byCheckout.id !== byMerchant.id) {
      throw new Error("Callback IDs resolve to different payment records.");
    }

    const payment = byCheckout || byMerchant;
    if (!payment) throw new Error("No payment record matches the verified transaction.");

    const storedIds = [payment.checkout_request_id, payment.merchant_request_id]
      .filter(Boolean)
      .map((id: string) => String(id));
    if (
      !storedIds.includes(safeTransaction) ||
      (safeCheckout && String(payment.checkout_request_id || "") !== safeCheckout) ||
      (safeMerchant && String(payment.merchant_request_id || "") !== safeMerchant) ||
      !amountsMatch(amount, payment.amount)
    ) {
      throw new Error("Provider settlement does not match the payment ledger.");
    }

    await this.markPaymentSuccessful(payment.id, settlement, {
      provider_callback: body,
      provider_settlement: {
        provider: settlement.provider,
        verification_method: settlement.verificationMethod,
        provider_status: settlement.providerStatus,
        transaction_id: safeTransaction,
        receipt_number: receiptNumber,
        amount,
        verified_at: settlement.verifiedAt,
      },
    });
  }

  /** Apply an authenticated provider failure only while the payment is pending. */
  async processFailureCallback(
    checkoutRequestId: string,
    merchantRequestId: string,
    resultCode: number,
    resultDesc: string,
    body: AnyCallbackBody | any
  ): Promise<void> {
    if (Number(resultCode) === 0) {
      throw new Error("A successful callback cannot be applied as a failure.");
    }

    const strictId = (value: string) => {
      const trimmed = String(value || "").trim();
      const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
      return trimmed === safe ? safe : "";
    };
    const checkout = strictId(checkoutRequestId);
    const merchant = strictId(merchantRequestId);
    if (!checkout && !merchant) throw new Error("Missing callback transaction ID.");

    let byCheckout: any = null;
    let byMerchant: any = null;
    if (checkout) {
      const { data, error } = await this.supabase
        .from("payments")
        .select("id, status, checkout_request_id, merchant_request_id")
        .eq("checkout_request_id", checkout)
        .maybeSingle();
      if (error) throw new Error("Could not resolve payment by checkout ID.");
      byCheckout = data;
    }
    if (merchant) {
      const { data, error } = await this.supabase
        .from("payments")
        .select("id, status, checkout_request_id, merchant_request_id")
        .eq("merchant_request_id", merchant)
        .maybeSingle();
      if (error) throw new Error("Could not resolve payment by merchant ID.");
      byMerchant = data;
    }
    if (byCheckout && byMerchant && byCheckout.id !== byMerchant.id) {
      throw new Error("Callback IDs resolve to different payment records.");
    }

    const payment = byCheckout || byMerchant;
    if (!payment) throw new Error("No payment record matches the callback.");
    if (
      (checkout && String(payment.checkout_request_id || "") !== checkout) ||
      (merchant && String(payment.merchant_request_id || "") !== merchant)
    ) {
      throw new Error("Callback IDs do not match the payment record.");
    }
    if (payment.status !== "pending") return;

    const { error } = await this.supabase
      .from("payments")
      .update({
        status: "failed",
        result_code: resultCode,
        result_desc: String(resultDesc || "Payment failed").slice(0, 300),
        raw_callback: body as unknown as Record<string, unknown>,
      })
      .eq("id", payment.id)
      .eq("status", "pending");
    if (error) throw new Error("Could not update failed payment status.");
  }
}
