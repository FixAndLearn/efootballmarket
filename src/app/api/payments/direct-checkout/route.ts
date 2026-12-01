import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PaymentService } from "@/services/paymentService";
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
  let reservedCheckout: { listingId: string; orderId: string } | null = null;

  const releaseUnusedClaim = async () => {
    if (providerRequestStarted) return;
    if (reservedCheckout) {
      const reservation = reservedCheckout;
      reservedCheckout = null;
      try {
        const { error } = await createAdminClient().rpc("release_listing_reservation", {
          p_listing_id: reservation.listingId,
          p_order_id: reservation.orderId,
        });
        if (error) console.warn("Listing reservation release failed:", error.message);
      } catch {
        console.warn("Could not release the unused listing reservation.");
      }
    }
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
        { error: "Too many checkout attempts. Please wait a moment before trying again." },
        { status: 429 }
      );
    }
    const json = await req.json();
    const parsed = directCheckoutSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid checkout request", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { listingId, phoneNumber, buyerName, offerId, paymentMode } = parsed.data;
    if (process.env.NODE_ENV === "production" && !hasServiceRoleKey()) {
      return NextResponse.json({ error: "Secure payment processing is temporarily unavailable." }, { status: 503 });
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
      return NextResponse.json({ error: "Listing not found or expired" }, { status: 404 });
    }

    if (listing.status !== "published") {
      return NextResponse.json({ error: "This listing is no longer available for purchase." }, { status: 400 });
    }
    const sellerProfile = Array.isArray(listing.seller) ? listing.seller[0] : listing.seller;
    if (!sellerProfile || sellerProfile.is_suspended) {
      return NextResponse.json({ error: "This listing is temporarily unavailable." }, { status: 409 });
    }

    // 2. Resolve the buyer before validating any negotiated price.
    const serverSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();

    const normPhone = normalizePhoneNumber(phoneNumber);
    if (!normPhone.isValid) {
      return NextResponse.json({ error: "Enter a valid M-Pesa phone number." }, { status: 400 });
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
        return NextResponse.json({ error: "Could not verify the accepted offer. Please retry." }, { status: 503 });
      }
      if (!offerData) {
        return NextResponse.json({ error: "Accepted offer not found for this listing." }, { status: 404 });
      }
      const offerText = `${offerData.note || ""} ${offerData.message || ""}`.trim();
      if (offerText.startsWith("[SWAP PROPOSAL]")) {
        return NextResponse.json({ error: "Swap proposals cannot be completed through purchase checkout." }, { status: 409 });
      }
      if (offerData.buyer_id ? offerData.buyer_id !== buyerId :
          normalizePhoneNumber(String(offerData.buyer_phone || "")).digits !== cleanDigits) {
        return NextResponse.json({ error: "This accepted offer belongs to a different buyer." }, { status: 403 });
      }
      const expiresAt = offerData.expires_at ? Date.parse(offerData.expires_at) : NaN;
      if (offerData.status !== "accepted" || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return NextResponse.json({ error: "This offer is not accepted or has expired." }, { status: 409 });
      }
      const agreedPrice = Number(offerData.offered_price ?? offerData.offer_amount);
      if (!Number.isFinite(agreedPrice) || agreedPrice < 100 || agreedPrice >= Number(listing.price)) {
        return NextResponse.json({ error: "The accepted offer price is invalid for this listing." }, { status: 409 });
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
          return NextResponse.json({ error: "Complete Google registration before checkout." }, { status: 403 });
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
      return NextResponse.json({ error: "You cannot purchase your own account listing." }, { status: 400 });
    }

    const suppliedIdempotencyKey = req.headers.get("x-idempotency-key")?.trim() || "";
    if (suppliedIdempotencyKey.length > 255) {
      return NextResponse.json({ error: "Idempotency key is too long." }, { status: 400 });
    }
    const idempotencyInput =
      suppliedIdempotencyKey || `${listingId}:${cleanDigits}:${finalPrice}:${paymentMode}`;
    const idempotencyKey = `direct-checkout:${buyerId}:${idempotencyInput}`;
    const idempotencyClaim = await claimIdempotencyKey<any>(idempotencyKey, 300000, 300000);
    if (idempotencyClaim.status === "cached") {
      return NextResponse.json({ ...idempotencyClaim.response, idempotent: true });
    }
    if (idempotencyClaim.status === "in_progress") {
      return NextResponse.json(
        { error: "A checkout with this idempotency key is already processing. Retry shortly." },
        { status: 409, headers: { "Retry-After": "2" } }
      );
    }

    claimedKey = { key: idempotencyKey, ownerToken: idempotencyClaim.ownerToken };

    const platformSettings = await getPlatformSettings(adminSupabase);
    const calculatedPlatformFee = calculateEscrowCommission(
      finalPrice,
      platformSettings.platformFeePercent
    );

    // 4. Reuse existing recent `payment_pending` order for this buyer + listing + price, or create atomically
    let order: any = null;
    const { data: reusableOrder, error: reusableOrderError } = await adminSupabase
      .from("orders")
      .select("*")
      .eq("buyer_id", buyerId)
      .eq("listing_id", listing.id)
      .eq("status", "payment_pending")
      .eq("total_amount", finalPrice)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (reusableOrderError) {
      await releaseUnusedClaim();
      return NextResponse.json(
        { error: "Could not prepare checkout. Please try again." },
        { status: 500 }
      );
    }

    if (reusableOrder) {
      // Re-acquire/refresh its reservation before every payment attempt. An old
      // payment_pending order may have outlived the original 30-minute hold.
      const { data: reserved, error: reserveError } = await adminSupabase.rpc(
        "reserve_listing_for_checkout",
        { p_listing_id: listing.id, p_order_id: reusableOrder.id, p_hold_minutes: 30 }
      );
      if (reserveError) {
        console.error("Could not reserve listing for checkout:", reserveError.message);
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Checkout protection is temporarily unavailable. Please try again shortly." }, { status: 503 });
      }
      if (reserved !== true) {
        await releaseUnusedClaim();
        return NextResponse.json(
          { error: "Another buyer is checking out this squad right now. It becomes available again in a few minutes if they do not complete payment." },
          { status: 409 }
        );
      }
      reservedCheckout = { listingId: listing.id, orderId: reusableOrder.id };
      order = reusableOrder;
    } else {
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
      const orderNumber = `EFM-${timestamp}-${random}`;

      const { data: createdOrder, error: orderError } = await adminSupabase
        .from("orders")
        .insert({
          order_number: orderNumber,
          listing_id: listing.id,
          buyer_id: buyerId,
          seller_id: listing.seller_id,
          total_amount: finalPrice,
          platform_fee: calculatedPlatformFee,
          seller_net_amount: Math.max(0, finalPrice - calculatedPlatformFee),
          currency: listing.currency || "KES",
          status: "payment_pending",
        })
        .select()
        .single();

      if (orderError || !createdOrder) {
        await releaseUnusedClaim();
        return NextResponse.json(
          { error: "Could not create the checkout order. Please try again." },
          { status: 500 }
        );
      }

      // Take a 30-minute reservation on the listing. Two buyers paying for one
      // squad means either a refund or a missing account, and with volume
      // growing that stops being theoretical.
      //
      // This runs BEFORE any payment is initiated. It changes no payment code:
      // it only decides whether this checkout is allowed to start. Losing the
      // race returns 409 and the order we just created is cancelled.
      const { data: reserved, error: reserveError } = await adminSupabase.rpc(
        "reserve_listing_for_checkout",
        { p_listing_id: listing.id, p_order_id: createdOrder.id, p_hold_minutes: 30 }
      );

      if (reserveError) {
        // Fail closed before any M-Pesa initiation if the single-buyer hold
        // cannot be established. No payment code is altered or invoked here.
        console.error("Could not reserve listing for checkout:", reserveError.message);
        await adminSupabase
          .from("orders")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrder.id)
          .eq("status", "payment_pending");
        await releaseUnusedClaim();
        return NextResponse.json({ error: "Checkout protection is temporarily unavailable. Please try again shortly." }, { status: 503 });
      } else if (reserved !== true) {
        await adminSupabase
          .from("orders")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", createdOrder.id)
          .eq("status", "payment_pending");
        await releaseUnusedClaim();
        return NextResponse.json(
          {
            error:
              "Another buyer is checking out this squad right now. It becomes available again in a few minutes if they do not complete payment.",
          },
          { status: 409 }
        );
      }

      reservedCheckout = { listingId: listing.id, orderId: createdOrder.id };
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
      return NextResponse.json({ error: "Could not verify escrow setup. Please retry." }, { status: 503 });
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
        return NextResponse.json({ error: "Existing escrow setup does not match this checkout." }, { status: 409 });
      }
    } else {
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
        return NextResponse.json({ error: "Could not secure escrow for this checkout. No payment was started." }, { status: 503 });
      }
    }

    if (paymentMode === "manual") {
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
          "30-minute hold locked. Send payment to Buy Goods Till 1572931 and submit your M-Pesa confirmation code below.",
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
      }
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
      tillNumber: "1572931",
      redirectUrl: `/orders/${order.id}`,
    };

    await completeIdempotencyKey(idempotencyKey, idempotencyClaim.ownerToken, responsePayload, 300000);
    claimedKey = null;

    return NextResponse.json(responsePayload);
  } catch {
    await releaseUnusedClaim();
    // Do not expose or log provider errors that may contain credential-bearing URLs.
    console.error("Direct checkout failed.");
    return NextResponse.json(
      { error: "Could not process checkout. Please try again later." },
      { status: 500 }
    );
  }
}
