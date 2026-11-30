import { randomUUID } from "crypto";
import { mpesaClient } from "@/lib/mpesa/client";
import {
  amountsMatch,
  normalizeMpesaReceiptNumber,
  normalizePositiveAmount,
} from "@/lib/mpesa/settlement";
import { VerifiedMpesaSettlement } from "@/lib/mpesa/types";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { getClientIp, isValidUuid } from "@/lib/security/guards";
import {
  checkRateLimit,
  claimIdempotencyKey,
  completeIdempotencyKey,
  releaseIdempotencyKey,
} from "@/lib/security/rateLimiter";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { TournamentService } from "@/services/tournamentService";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const STALE_PENDING_AGE_MS = 5 * 60 * 1000;

export async function POST(req: NextRequest) {
  let providerRequestAttempted = false;
  let createdReservationId: string | null = null;
  let claimedKey: { key: string; ownerToken: string } | null = null;

  const releaseUnusedClaim = async () => {
    if (!claimedKey || providerRequestAttempted) return;
    const claim = claimedKey;
    claimedKey = null;
    try {
      await releaseIdempotencyKey(claim.key, claim.ownerToken);
    } catch {
      console.warn("Could not release an unused tournament STK idempotency claim.");
    }
  };

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    const verifiedUserId = authUser?.id || null;
    if (!verifiedUserId) {
      return NextResponse.json(
        {
          error:
            "Community Membership Required: Only signed-in members can join tournaments. Please log in or register first.",
        },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { tournament_id, gamer_tag, friend_id, phone_number } = body;

    if (!tournament_id || !gamer_tag || !friend_id || !phone_number) {
      return NextResponse.json(
        { error: "Tournament ID, Gamer Tag, Friend ID, and Safaricom Phone Number are required." },
        { status: 400 }
      );
    }

    if (!isValidUuid(String(tournament_id))) {
      return NextResponse.json({ error: "Invalid tournament ID." }, { status: 400 });
    }

    const client = hasServiceRoleKey() ? createAdminClient() : supabase;
    const { data: callerProf, error: callerProfError } = await client
      .from("profiles")
      .select("is_suspended")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (callerProfError || !callerProf) {
      return NextResponse.json(
        { error: "Could not verify account status. Please try again." },
        { status: 503 }
      );
    }

    if (callerProf.is_suspended) {
      return NextResponse.json(
        { error: "Your account is suspended and cannot join tournaments." },
        { status: 403 }
      );
    }

    const ip = getClientIp(req);
    const rateCheck = await checkRateLimit(`tourney_stk:${verifiedUserId}:${ip}`, 5, 60000);
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many payment attempts. Please wait a minute before requesting another STK Push." },
        { status: 429 }
      );
    }

    const tourney = await TournamentService.getTournamentById(String(tournament_id));
    if (!tourney) {
      return NextResponse.json({ error: "Tournament not found." }, { status: 404 });
    }

    if (tourney.status !== "registration_open") {
      return NextResponse.json(
        { error: "Registration is closed for this tournament." },
        { status: 400 }
      );
    }

    if (tourney.entry_fee_kes <= 0) {
      return NextResponse.json(
        { error: "This is a free tournament! Register directly with zero payment." },
        { status: 400 }
      );
    }

    const participants = tourney.participants || [];
    if (participants.length >= tourney.max_players) {
      return NextResponse.json(
        { error: "This tournament is already full. No remaining slots." },
        { status: 400 }
      );
    }

    const cleanFriendId = String(friend_id).trim().toLowerCase();
    if (participants.some((p) => p.friend_id.trim().toLowerCase() === cleanFriendId)) {
      return NextResponse.json(
        { error: "A player with this eFootball Friend ID has already registered." },
        { status: 400 }
      );
    }

    if (participants.some((p) => p.user_id === verifiedUserId)) {
      return NextResponse.json(
        { error: "You have already joined this tournament with your account." },
        { status: 400 }
      );
    }

    const normalizedPhone = mpesaClient.normalizePhoneNumber(String(phone_number));
    if (normalizedPhone.length < 12) {
      return NextResponse.json(
        { error: "Please enter a valid Safaricom phone number (e.g. 0712345678 or 254712345678)." },
        { status: 400 }
      );
    }

    const suppliedIdempotencyKey = req.headers.get("x-idempotency-key")?.trim() || "";
    if (suppliedIdempotencyKey.length > 255) {
      return NextResponse.json({ error: "Idempotency key is too long." }, { status: 400 });
    }

    const idempotencyInput =
      suppliedIdempotencyKey || `${tourney.id}:${normalizedPhone}:${cleanFriendId}`;
    const idempotencyKey = `tourney-stk:${verifiedUserId}:${idempotencyInput}`;
    const idempotencyClaim = await claimIdempotencyKey<any>(idempotencyKey, 300000, 300000);
    if (idempotencyClaim.status === "cached") {
      return NextResponse.json({ ...idempotencyClaim.response, idempotent: true });
    }
    if (idempotencyClaim.status === "in_progress") {
      return NextResponse.json(
        { error: "A payment request is already processing. Retry shortly." },
        { status: 409, headers: { "Retry-After": "2" } }
      );
    }
    claimedKey = { key: idempotencyKey, ownerToken: idempotencyClaim.ownerToken };

    const existingPayment = await TournamentService.getLatestPaymentForUser(tourney.id, verifiedUserId);
    if (existingPayment?.status === "pending") {
      const pendingTxId = existingPayment.checkout_request_id || existingPayment.merchant_request_id;
      let isGenuineFailure = false;
      let failureDesc = "Previous M-Pesa prompt expired without confirmation.";

      if (pendingTxId && mpesaClient.supportsIncomingStatusChecks()) {
        const liveStatus = await mpesaClient.checkIncomingPaymentStatus(
          pendingTxId,
          existingPayment.merchant_request_id || undefined
        );
        const expectedAmt = normalizePositiveAmount(existingPayment.amount);
        const settledAmt = normalizePositiveAmount(liveStatus?.amount);
        const receipt = normalizeMpesaReceiptNumber(liveStatus?.receiptNumber);

        if (
          liveStatus?.isSuccess &&
          receipt &&
          expectedAmt !== null &&
          settledAmt !== null &&
          amountsMatch(expectedAmt, tourney.entry_fee_kes) &&
          amountsMatch(settledAmt, expectedAmt)
        ) {
          const settlement: VerifiedMpesaSettlement = {
            provider: mpesaClient.getIncomingPaymentProvider(),
            verificationMethod: "provider_status_query",
            providerStatus: "completed",
            transactionId: pendingTxId,
            checkoutRequestId: existingPayment.checkout_request_id || undefined,
            merchantRequestId: existingPayment.merchant_request_id || undefined,
            receiptNumber: receipt,
            amount: settledAmt,
            verifiedAt: new Date().toISOString(),
          };
          const settled = await TournamentService.confirmTournamentPayment(pendingTxId, settlement);
          if (settled.success) {
            await dispatchAdminWhatsAppAlert({
              eventType: "TOURNAMENT_REGISTRATION",
              listingTitle: tourney.title || "eFootball Tournament",
              username: `${existingPayment.gamer_tag || "Player"} (PROVIDER CONFIRMED)`,
              buyerPhone: existingPayment.phone_number || liveStatus.phoneNumber || "",
              amount: settledAmt,
              details: `Gamer Tag: ${existingPayment.gamer_tag} | Friend ID: ${existingPayment.friend_id} | M-Pesa Receipt: ${receipt} | Till 1572931`,
            }).catch(() => console.warn("Tournament payment alert failed."));

            await releaseUnusedClaim();
            return NextResponse.json(
              {
                error: "Your earlier M-Pesa payment was already confirmed and your slot is now registered!",
                alreadySettled: true,
                receiptNumber: receipt,
              },
              { status: 409 }
            );
          }
        }

        const descLower = String(liveStatus?.resultDesc || "").toLowerCase();
        isGenuineFailure = Boolean(
          liveStatus &&
            !liveStatus.isSuccess &&
            !descLower.includes("pending") &&
            (liveStatus.resultCode === 1037 ||
              descLower.includes("cancelled") ||
              descLower.includes("cancel") ||
              descLower.includes("rule limited") ||
              descLower.includes("timeout"))
        );
        if (isGenuineFailure && liveStatus?.resultDesc) {
          failureDesc = liveStatus.resultDesc;
        }
      }

      const createdAtMs = Date.parse(existingPayment.created_at || "");
      const isStalePending =
        !Number.isFinite(createdAtMs) || Date.now() - createdAtMs >= STALE_PENDING_AGE_MS;

      if ((isGenuineFailure || isStalePending) && pendingTxId) {
        await TournamentService.failTournamentPayment(pendingTxId, failureDesc);
      } else {
        await releaseUnusedClaim();
        return NextResponse.json(
          {
            error:
              "An M-Pesa prompt is already active for this tournament. Enter your PIN on your phone or resume status verification below.",
            checkoutRequestId: existingPayment.checkout_request_id,
          },
          { status: 409 }
        );
      }
    }

    if (!mpesaClient.isIncomingProviderConfigured()) {
      await releaseUnusedClaim();
      return NextResponse.json(
        {
          error: "M-Pesa STK Push is temporarily unavailable. Please use account balance or contact support.",
          code: "PROVIDER_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const orderRef = `TRN-${tourney.id.slice(0, 6)}-${Date.now().toString().slice(-4)}`;
    const reservationId = randomUUID();
    createdReservationId = reservationId;

    // Persist a pending payment reservation before contacting M-Pesa.
    const paymentReservation = await TournamentService.createTournamentPayment({
      tournament_id: tourney.id,
      user_id: verifiedUserId,
      gamer_tag: String(gamer_tag).trim(),
      friend_id: String(friend_id).trim(),
      phone_number: normalizedPhone,
      amount: tourney.entry_fee_kes,
      checkout_request_id: reservationId,
    });

    const stkResponse = await mpesaClient.initiateStkPush(
      {
        phoneNumber: normalizedPhone,
        amount: tourney.entry_fee_kes,
        orderNumber: orderRef,
        description: `Entry: ${tourney.title.slice(0, 20)}`,
      },
      () => {
        providerRequestAttempted = true;
      }
    );

    const checkoutRequestId = stkResponse.CheckoutRequestID;
    if (!checkoutRequestId) {
      return NextResponse.json(
        {
          error:
            "The payment prompt could not be confirmed. A pending request was recorded; contact support before retrying.",
        },
        { status: 503 }
      );
    }

    await TournamentService.attachTournamentPaymentRequestIds(
      paymentReservation,
      checkoutRequestId,
      stkResponse.MerchantRequestID
    );

    const payload = {
      success: true,
      checkoutRequestId,
      customerMessage:
        stkResponse.CustomerMessage ||
        `M-Pesa STK Push sent to ${normalizedPhone}. Please check your phone and enter your PIN.`,
    };
    await completeIdempotencyKey(idempotencyKey, idempotencyClaim.ownerToken, payload, 300000);
    claimedKey = null;

    return NextResponse.json(payload);
  } catch (error: any) {
    if (!providerRequestAttempted && createdReservationId) {
      await TournamentService.failTournamentPayment(
        createdReservationId,
        "STK Push aborted before contacting provider."
      ).catch(() => {});
    }
    await releaseUnusedClaim();

    const rawMessage = String(error?.message || "unknown error");
    console.error(
      "[tournament-stkpush] initiation failed:",
      mpesaClient.sanitizeProviderError(rawMessage)
    );
    const isConfigFault = /not configured|not reachable|verification is not configured/i.test(
      rawMessage
    );

    return NextResponse.json(
      {
        error: providerRequestAttempted
          ? "The M-Pesa prompt may have been sent, but its status could not be confirmed. Do not retry yet; check payment status or contact support."
          : isConfigFault
          ? "M-Pesa payments are temporarily unavailable. Please try account balance or contact support."
          : "Could not send the M-Pesa STK prompt. Please verify your number and try again.",
        code: isConfigFault ? "PROVIDER_NOT_CONFIGURED" : "STK_INITIATION_FAILED",
      },
      { status: isConfigFault || providerRequestAttempted ? 503 : 502 }
    );
  }
}
