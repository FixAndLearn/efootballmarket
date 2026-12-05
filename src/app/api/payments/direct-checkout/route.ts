import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PaymentService } from "@/services/paymentService";
import { mpesaClient } from "@/lib/mpesa/client";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import {
  checkRateLimit,
  claimIdempotencyKey,
  completeIdempotencyKey,
  releaseIdempotencyKey,
} from "@/lib/security/rateLimiter";
import { calculateEscrowCommission } from "@/lib/utils/commission";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { canProvisionGoogleProfile } from "@/lib/auth/googleConsent";
import { isValidUuid } from "@/lib/security/guards";
import {
  PaymentRetryableError,
  PaymentReconciliationError,
  isRetrySafePaymentError,
} from "@/lib/mpesa/checkoutErrors";
import { z } from "zod";

export const dynamic = "force-dynamic";

const directCheckoutSchema = z.object({
  listingId: z.string().min(1, "Listing ID required"),
  phoneNumber: z.string().min(9, "Valid Safaricom phone number required"),
  buyerName: z.string().optional(),
  offerId: z.string().optional(),
  paymentMode: z.enum(["stk", "manual"]).optional().default("stk"),
});

export async function POST(req: NextRequest) {
  let claimedKey: { key: string; ownerToken: string } | null = null;
  let providerRequestStarted = false;
  // Hoisted so the catch can point the buyer at the right Order Room even when
  // a late failure interrupts the flow.
  let order: any = null;

  const releaseUnusedClaim = async () => {
    if (providerRequestStarted) return;
    // Do not drop a listing reservation on an ambiguous failure. The Manual
    // Till number may already be known and a transfer can exist even when no
    // local payment row was saved. Reuse this order or reconcile it with the
    // Till statement; never make the squad available to a competing buyer.
    if (!claimedKey) return;
    const claim = claimedKey;
    claimedKey = null;
    try {
      await releaseIdempotencyKey(claim.key, claim.ownerToken);
    } catch {
      console.warn("Could not release an unused direct-checkout idempotency claim.");
    }
  };

  try {
    const forwarded = req.headers.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : "127.0.0.1";
    const rateCheck = await checkRateLimit(`checkout:${ip}`, 12, 60000);

    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many checkout attempts. Please wait a moment before trying again.", retrySafe: true },
        { status: 429 }
      );
    }
    const json = await req.json();
    const parsed = directCheckoutSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid checkout request", details: parsed.error.format(), retrySafe: true },
        { status: 400 }
      );
    }

    const { listingId, phoneNumber, buyerName, offerId, paymentMode } = parsed.data;
    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: "Protected checkout is unavailable without a service connection. No payment was started.", retrySafe: true }, { status: 503 });
    }
    const adminSupabase = createAdminClient();

    // 1. Fetch listing
    const { data: listing, error: listingError } = await adminSupabase
      .from("listings")
      .select("*, seller:profiles(username, phone_number, is_suspended)")
      .eq("id", listingId)
      .is("deleted_at", null)
      .single();

    if (listingError || !listing) {
      return NextResponse.json({ error: "Listing not found or expired", retrySafe: true }, { status: 404 });
    }

    if (listing.status !== "published") {
      return NextResponse.json({ error: "This listing is no longer available for purchase.", retrySafe: true }, { status: 400 });
    }
    const sellerProfile = Array.isArray(listing.seller) ? listing.seller[0] : listing.seller;
    if (!sellerProfile || sellerProfile.is_suspended) {
      return NextResponse.json({ error: "This listing is temporarily unavailable.", retrySafe: true }, { status: 409 });
    }

    // 2. Resolve the buyer before validating any negotiated price.
    const serverSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();

    const normPhone = normalizePhoneNumber(phoneNumber);
    if (!normPhone.isValid || !/^254[17]\d{8}$/.test(normPhone.digits)) {
      return NextResponse.json({ error: "Enter a valid Kenyan M-Pesa mobile number.", retrySafe: true }, { status: 400 });
    }
    const internationalPhone = normPhone.international;
    const cleanDigits = normPhone.digits;
    const buyerId = user?.id;

    if (!buyerId) {
      return NextResponse.json(
        {
          error:
            "Please sign in or create a free account first so your encrypted Konami ID credentials can be delivered privately to your Order Room.",
          requiresAuth: true,
        },
        { status: 401 }
      );
    }

    // 3. A supplied offer ID must resolve to this buyer's live, unexpired
    // accepted offer for this listing. Never silently fall back to list price.
    let finalPrice = Number(listing.price);
    if (offerId) {
      const { data: offerData, error: offerError } = await adminSupabase
        .from("listing_offers")
        .select("id, buyer_id, buyer_phone, status, expires_at, offered_price, offer_amount, note, message")
        .eq("id", offerId)
        .eq("listing_id", listingId)
        .maybeSingle();

      if (offerError) {
        console.error("Offer verification failed:", offerError.message);
        return NextResponse.json({ error: "Could not verify the accepted offer. Please retry.", retrySafe: true }, { status: 503 });
      }
      if (!offerData) {
        return NextResponse.json({ error: "Accepted offer not found for this listing.", retrySafe: true }, { status: 404 });
      }
      const offerText = `${offerData.note || ""} ${offerData.message || ""}`.trim();
      if (offerText.startsWith("[SWAP PROPOSAL]")) {
        return NextResponse.json({ error: "Swap proposals cannot be completed through purchase checkout.", retrySafe: false }, { status: 409 });
      }
      if (offerData.buyer_id ? offerData.buyer_id !== buyerId :
          normalizePhoneNumber(String(offerData.buyer_phone || "")).digits !== cleanDigits) {
        return NextResponse.json({ error: "This accepted offer belongs to a different buyer.", retrySafe: true }, { status: 403 });
      }
      const expiresAt = offerData.expires_at ? Date.parse(offerData.expires_at) : NaN;
      if (offerData.status !== "accepted" || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return NextResponse.json({ error: "This offer is not accepted or has expired.", retrySafe: true }, { status: 409 });
      }
      const agreedPrice = Number(offerData.offered_price ?? offerData.offer_amount);
      if (!Number.isFinite(agreedPrice) || agreedPrice < 100 || agreedPrice >= Number(listing.price)) {
        return NextResponse.json({ error: "The accepted offer price is invalid for this listing.", retrySafe: true }, { status: 409 });
      }
      finalPrice = agreedPrice;
    }

    // Ensure authenticated buyer has a public.profiles row before order FK insert
    try {
      const { data: existingProfile } = await adminSupabase
        .from("profiles")
        .select("id")
        .eq("id", buyerId)
        .maybeSingle();

      if (!existingProfile) {
        if (!canProvisionGoogleProfile(user)) {
          return NextResponse.json({ error: "Complete Google registration before checkout.", retrySafe: true }, { status: 403 });
        }
        const cleanId = buyerId.replace(/-/g, "").slice(0, 6);
        const baseName = (
          buyerName?.trim() ||
          user.user_metadata?.username ||
          user.email?.split("@")[0] ||
          "trader"
        )
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "")
          .slice(0, 16);

        await adminSupabase.from("profiles").upsert(
          {
            id: buyerId,
            // 16 + "_" + 6 = 23 characters, inside the 24 character limit.
            username: `${baseName || "trader"}_${cleanId}`,
            first_name: buyerName?.trim() || user.user_metadata?.first_name || "Trader",
            phone_number: internationalPhone,
            country: "KEN",
            email: user.email || null,
            role: "user",
          },
          { onConflict: "id" }
        );
      }
    } catch (profErr) {
      console.warn("Buyer profile sync note:", profErr);
    }

    if (listing.seller_id === buyerId) {
      return NextResponse.json({ error: "You cannot purchase your own account listing.", retrySafe: true }, { status: 400 });
    }

    const suppliedIdempotencyKey = req.headers.get("x-idempotency-key")?.trim() || "";
    if (suppliedIdempotencyKey.length > 255) {
      return NextResponse.json({ error: "Idempotency key is too long.", retrySafe: true }, { status: 400 });
    }
    const idempotencyInput =
      suppliedIdempotencyKey || `${listingId}:${cleanDigits}:${finalPrice}:${paymentMode}`;
    // Never replay a cached pre-migration checkout as though it passed the
    // new atomic order/fee/reservation guard. Manual responses are never
    // replayed even inside this version: a transfer may already be in flight.
    const idempotencyKey = `${paymentMode === "manual" ? "direct-manual-v3" : "direct-checkout-v2"}:${buyerId}:${idempotencyInput}`;
    const idempotencyClaim = await claimIdempotencyKey<any>(idempotencyKey, 300000, 300000);
    if (idempotencyClaim.status === "cached") {
      if (paymentMode === "manual") {
        return NextResponse.json({
          error: "Manual Till checkout was already prepared. Open your Order Room and submit your receipt; do not pay twice.",
          orderId: idempotencyClaim.response?.orderId || null,
          retrySafe: false,
        }, { status: 409 });
      }
      return NextResponse.json({ ...idempotencyClaim.response, idempotent: true });
    }
    if (idempotencyClaim.status === "in_progress") {
      return NextResponse.json(
        { error: "A checkout with this idempotency key is already processing. Retry shortly.", retrySafe: true },
        { status: 409, headers: { "Retry-After": "2" } }
      );
    }

    claimedKey = { key: idempotencyKey, ownerToken: idempotencyClaim.ownerToken };

    const platformSettings = await getPlatformSettings(adminSupabase, { fresh: true });
    if (platformSettings.source !== "database") {
      await releaseUnusedClaim();
      return NextResponse.json(
        { error: "Checkout fees cannot be verified right now. No payment was started; please retry later.", retrySafe: true },
        { status: 503 }
      );
    }
    const calculatedPlatformFee = calculateEscrowCommission(
      finalPrice,
      platformSettings.platformFeePercent
    );

    // 4. Reuse a pending order only if the versioned DB guard can still
    // reserve it. New orders/holds/escrow are created together in one RPC:
    // a losing checkout must not leave a cancelled order that forever blocks
    // the winning buyer's protected listing.
    let preparedNewOrderId: string | null = null;
    const { data: reusableOrder, error: reusableOrderError } = await adminSupabase
      .from("orders")
      .select("*")
      .eq("buyer_id", buyerId)
      .eq("listing_id", listing.id)
      .eq("status", "payment_pending")
      .eq("order_type", "purchase")
      .is("swap_buyer_listing_id", null)
      .eq("total_amount", finalPrice)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (reusableOrderError) {
      await releaseUnusedClaim();
      return NextResponse.json(
        { error: "Could not prepare checkout. Please try again.", retrySafe: true },
        { status: 500 }
      );
    }

    if (reusableOrder) {
      // Re-acquire/refresh its reservation before every payment attempt. An old
      // payment_pending order may have outlived the original 30-minute hold.
      const { data: reserved, error: reserveError } = await adminSupabase.rpc(
        process.env.LISTING_CLEARANCE_V3_ENABLED === "true" ? "reserve_protected_purchase_checkout_v3" : "reserve_protected_purchase_checkout_v2",
        { p_listing_id: listing.id, p_order_id: reusableOrder.id, p_hold_minutes: 30 }
      );
      if (reserveError) {
        console.error("Could not reserve listing for checkout:", reserveError.message);
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Checkout protection is temporarily unavailable. Please try again shortly.", retrySafe: true }, { status: 503 });
      }
      if (reserved !== true) {
        await releaseUnusedClaim();
        return NextResponse.json(
          { error: "This squad has an unsettled checkout. No new payment was requested; contact the Escrow Desk if you already paid.", retrySafe: false },
          { status: 409 }
        );
      }
      order = reusableOrder;
    } else {
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
      const orderNumber = `EFM-${timestamp}-${random}`;

      // Without the proposed migration this symbol is missing, so checkout
      // fails before a payment row, Till instruction or provider request. The
      // RPC locks the listing, checks ALL prior orders (even legacy cancelled
      // ones), validates the accepted offer and current fee, then inserts the
      // order, hold and pending escrow as one transaction.
      const { data: createdId, error: preparationError } = await adminSupabase.rpc(
        process.env.LISTING_CLEARANCE_V3_ENABLED === "true" ? "create_protected_purchase_order_v3" : "create_protected_purchase_order_v2",
        {
          p_listing_id: listing.id,
          p_buyer_id: buyerId,
          p_order_number: orderNumber,
          p_total_amount: finalPrice,
          p_platform_fee: calculatedPlatformFee,
          p_buyer_phone: cleanDigits,
          p_offer_id: offerId || null,
          p_hold_minutes: 30,
        }
      );
      if (preparationError || (createdId !== null && !isValidUuid(createdId))) {
        console.error("Could not atomically prepare protected checkout:", preparationError?.message || "invalid order ID");
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Protected checkout could not be prepared. No payment was started.", retrySafe: true }, { status: 503 });
      }
      if (!createdId) {
        await releaseUnusedClaim();
        return NextResponse.json({
          error: "This squad has a prior or concurrent checkout that needs reconciliation. No new payment was requested; contact the Escrow Desk if you already paid.",
          retrySafe: false,
        }, { status: 409 });
      }
      preparedNewOrderId = createdId;
      const { data: createdOrder, error: orderReadError } = await adminSupabase
        .from("orders")
        .select("*")
        .eq("id", createdId)
        .maybeSingle();
      if (orderReadError || !createdOrder ||
          createdOrder.id !== createdId || createdOrder.buyer_id !== buyerId ||
          createdOrder.seller_id !== listing.seller_id ||
          createdOrder.listing_id !== listing.id ||
          createdOrder.status !== "payment_pending" ||
          createdOrder.order_type !== "purchase" ||
          Number(createdOrder.total_amount) !== finalPrice ||
          Number(createdOrder.platform_fee) !== calculatedPlatformFee) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Protected order could not be verified. No payment was started; contact the Escrow Desk.", retrySafe: true }, { status: 503 });
      }
      order = createdOrder;
    }

    // Ensure every order, including a reused pending order, has a consistent
    // escrow ledger before any provider request can be started.
    const { data: existingEscrow, error: escrowLookupError } = await adminSupabase
      .from("escrow_accounts")
      .select("id, buyer_id, seller_id, gross_amount, fee_amount, net_amount, currency, escrow_state")
      .eq("order_id", order.id)
      .maybeSingle();
    if (escrowLookupError) {
      await releaseUnusedClaim();
      return NextResponse.json({ error: "Could not verify escrow setup. Please retry.", retrySafe: true }, { status: 503 });
    }

    const expectedFee = Number(order.platform_fee ?? calculatedPlatformFee);
    const expectedNet = Math.max(0, finalPrice - expectedFee);
    if (existingEscrow) {
      if (
        existingEscrow.buyer_id !== buyerId ||
        existingEscrow.seller_id !== listing.seller_id ||
        Number(existingEscrow.gross_amount) !== finalPrice ||
        Number(existingEscrow.fee_amount) !== expectedFee ||
        Number(existingEscrow.net_amount) !== expectedNet ||
        existingEscrow.currency !== (listing.currency || "KES") ||
        existingEscrow.escrow_state !== "pending"
      ) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Existing escrow setup does not match this checkout.", retrySafe: false }, { status: 409 });
      }
    } else {
      if (preparedNewOrderId) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Protected escrow ledger could not be verified. No payment was started.", retrySafe: true }, { status: 503 });
      }
      // Repair only a legacy pending order, not a newly prepared checkout.
      const { error: escrowInsertError } = await adminSupabase.from("escrow_accounts").insert({
        order_id: order.id,
        buyer_id: buyerId,
        seller_id: listing.seller_id,
        gross_amount: finalPrice,
        fee_amount: expectedFee,
        net_amount: expectedNet,
        currency: listing.currency || "KES",
        escrow_state: "pending",
      });
      if (escrowInsertError) {
        console.error("Escrow ledger insert failed:", escrowInsertError.message);
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Could not secure escrow for this checkout. No payment was started.", retrySafe: true }, { status: 503 });
      }
    }

    if (paymentMode === "manual") {
      // A legacy (pre-v2) order may have shown Till instructions without saving
      // a payment row, so it stays blocked. An atomic v2 order only ever shows
      // Till details AFTER a durable intent row exists, so a v2 order with zero
      // attempts (checked below) provably never issued instructions and may
      // safely prepare its first Manual Till attempt even when resumed.
      if (!preparedNewOrderId && order.checkout_protocol_version !== 2) {
        await releaseUnusedClaim();
        return NextResponse.json({
          error: "An existing order may already have shown Till instructions. Do not pay twice; submit any receipt in your Order Room or ask the Escrow Desk to reconcile it.",
          orderId: order.id,
          retrySafe: false,
        }, { status: 409 });
      }
      // The instructions and amount are only returned after a durable attempt
      // row exists. Manual Till payments do not have an STK checkout ID; a
      // missing receipt claim must never make this order safe to cancel or
      // allow another checkout to inherit the listing after 30 minutes.
      const { data: attempts, error: attemptsError, count: attemptCount } = await adminSupabase
        .from("payments")
        .select("id, status, checkout_request_id, merchant_request_id, raw_callback", { count: "exact" })
        .eq("order_id", order.id);
      if (attemptsError || !Array.isArray(attempts) || attemptCount !== attempts.length) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Could not check payment history. Till instructions were not issued; contact support if you already paid.", retrySafe: false }, { status: 503 });
      }
      // This order was just created in one DB transaction. ANY existing
      // attempt means a concurrent request might already have shown Till
      // instructions or started a provider push. Never replay the details,
      // even if that row looks like an old Manual Till intent.
      if (attempts.length > 0) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "A payment attempt already exists. Do not pay twice; submit any receipt in your Order Room or ask the Escrow Desk to reconcile it.", retrySafe: false }, { status: 409 });
      }
      const { data: intent, error: intentError } = await adminSupabase
        .from("payments")
        .insert({
          order_id: order.id,
          payment_method: "mpesa",
          phone_number: cleanDigits,
          amount: finalPrice,
          currency: order.currency || "KES",
          status: "pending",
          raw_callback: {
            verification_state: "manual_till_instructions_issued",
            instructions_issued_at: new Date().toISOString(),
          },
        })
        .select("id")
        .maybeSingle();
      if (intentError || !intent) {
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Could not record a Manual Till payment attempt. Do not pay yet; contact support if you already transferred.", retrySafe: true }, { status: 503 });
      }

      dispatchAdminWhatsAppAlert({
        eventType: "NEW_ORDER_CREATED",
        orderId: order.id,
        orderNumber: order.order_number,
        listingTitle: listing.title,
        amount: finalPrice,
        buyerPhone: internationalPhone,
      }).catch(() => {});

      const manualPayload = {
        success: true,
        manualMode: true,
        orderId: order.id,
        orderNumber: order.order_number,
        totalAmount: finalPrice,
        checkoutRequestId: "",
        customerMessage:
          "Order and payment attempt recorded. Send the exact amount once to Buy Goods Till 1572931, then submit your M-Pesa confirmation code; the order stays pending until verified.",
        tillNumber: "1572931",
        redirectUrl: `/orders/${order.id}`,
      };

      await completeIdempotencyKey(
        idempotencyKey,
        idempotencyClaim.ownerToken,
        manualPayload,
        300000
      );
      claimedKey = null;

      return NextResponse.json(manualPayload);
    }

    // 6. Trigger M-Pesa STK Push
    const paymentService = new PaymentService(adminSupabase);
    const paymentResult = await paymentService.initiateOrderPayment(
      order.id,
      cleanDigits,
      () => {
        providerRequestStarted = true;
      },
      Boolean(preparedNewOrderId)
    );

    // Automated WhatsApp alert to Brian Okibo (+254105472373)
    dispatchAdminWhatsAppAlert({
      eventType: "NEW_ORDER_CREATED",
      orderId: order.id,
      orderNumber: order.order_number,
      listingTitle: listing.title,
      amount: finalPrice,
      buyerPhone: internationalPhone,
    }).catch(() => {});

    const responsePayload = {
      success: true,
      orderId: order.id,
      orderNumber: order.order_number,
      totalAmount: finalPrice,
      checkoutRequestId: paymentResult.checkoutRequestId,
      customerMessage: paymentResult.customerMessage,
      // STK requests do not authorize a second, manual Till transfer.
      redirectUrl: `/orders/${order.id}`,
    };

    await completeIdempotencyKey(idempotencyKey, idempotencyClaim.ownerToken, responsePayload, 300000);
    claimedKey = null;

    return NextResponse.json(responsePayload);
  } catch (error) {
    await releaseUnusedClaim();
    // Do not expose or log provider errors that may contain credential-bearing
    // URLs. Classify the failure so the checkout form can tell a definitive
    // no-payment failure (safe to retry) from an ambiguous one (keep locked).
    if (error instanceof PaymentRetryableError) {
      console.error("Direct checkout failed (retry-safe):", error.code);
      return NextResponse.json(
        { error: error.message, code: error.code, retrySafe: true, orderId: order?.id ?? null },
        { status: 503 }
      );
    }
    if (error instanceof PaymentReconciliationError) {
      console.error("Direct checkout failed (reconciliation):", error.code);
      return NextResponse.json(
        { error: error.message, code: error.code, retrySafe: false, orderId: order?.id ?? null },
        { status: 409 }
      );
    }
    if (isRetrySafePaymentError(error)) {
      // A tagged pre-provider fault: no request reached M-Pesa. Return a generic
      // safe message rather than the raw provider detail.
      console.error("Direct checkout failed (pre-provider, retry-safe).");
      return NextResponse.json(
        {
          error: "M-Pesa could not be reached and no payment was started. Please try again in a moment.",
          code: "PROVIDER_NOT_STARTED",
          retrySafe: true,
          orderId: order?.id ?? null,
        },
        { status: 503 }
      );
    }
    // Log a sanitized, actionable reason. A provider rejection or network fault
    // on the STK leg previously surfaced only as "ambiguous" with no cause, which
    // is why a prompt that never arrived could not be diagnosed from the logs.
    console.error(
      "Direct checkout failed (ambiguous) order=%s reason=%s",
      order?.id ?? "none",
      mpesaClient.sanitizeProviderError(String((error as Error)?.message || error))
    );
    return NextResponse.json(
      {
        error: "Checkout could not be confirmed. A payment may already be in flight; do not transfer again. Check your Order Room or contact the Escrow Desk with your receipt.",
        code: "CHECKOUT_AMBIGUOUS",
        retrySafe: false,
        orderId: order?.id ?? null,
      },
      { status: 503 }
    );
  }
}
