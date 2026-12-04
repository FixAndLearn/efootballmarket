import { mpesaClient } from "@/lib/mpesa/client";
import { VerifiedMpesaSettlement } from "@/lib/mpesa/types";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  amountsMatch,
  isVerifiedSettlementClaim,
  normalizeMpesaReceiptNumber,
  normalizePositiveAmount,
} from "@/lib/mpesa/settlement";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import {
  getClientIp,
  isValidUuid,
  maskPhoneNumber,
  sanitizeTransactionId,
} from "@/lib/security/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { TournamentService } from "@/services/tournamentService";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, proxy-revalidate",
  "CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  Expires: "0",
};

/**
 * GET /api/tournaments/payment-status
 * Real-time polling endpoint to detect M-Pesa STK Push payment settlements instantly.
 */
export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`tourney_pay_status:${ip}`, 90, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many status checks. Please wait a moment." },
        { status: 429, headers: NO_CACHE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const checkoutRequestId = sanitizeTransactionId(searchParams.get("checkoutRequestId"));
    const rawTournamentId = searchParams.get("tournamentId");
    const tournamentId = rawTournamentId && isValidUuid(rawTournamentId) ? rawTournamentId : null;
    const userId = searchParams.get("userId");
    const phoneNumber = searchParams.get("phone") || searchParams.get("phoneNumber");
    const forceCheck = searchParams.get("forceCheck") === "true";

    if (rawTournamentId && !tournamentId) {
      return NextResponse.json(
        { error: "Invalid tournament ID." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    const sanitizeParticipant = (p: any) =>
      p
        ? {
            gamer_tag: p.gamer_tag,
            friend_id: p.friend_id,
            phone_number: maskPhoneNumber(p.phone_number),
            payment_status: p.payment_status,
            payment_method: p.payment_method,
            amount_paid: p.amount_paid,
            seed: p.seed,
          }
        : null;

    // 1. Resolve payment record
    let payment = checkoutRequestId ? await TournamentService.getTournamentPayment(checkoutRequestId) : null;

    if (!payment && tournamentId && authUser && (userId || phoneNumber)) {
      const safeUserId = userId && userId === authUser.id ? userId : authUser.id;
      payment = await TournamentService.getLatestPaymentForUser(
        tournamentId,
        safeUserId,
        phoneNumber ? mpesaClient.normalizePhoneNumber(phoneNumber) : undefined
      );
    }

    const isPaymentOwner = Boolean(
      authUser && payment?.user_id && payment.user_id === authUser.id
    );
    if (payment && authUser && payment.user_id && payment.user_id !== authUser.id) {
      return NextResponse.json(
        { error: "This payment request belongs to another account." },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }
    if (payment && forceCheck && !isPaymentOwner) {
      return NextResponse.json(
        { error: "Sign in to the account that started this payment before confirming a failed prompt." },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    // 2. A completed row is trusted only if its receipt has a matching global claim.
    if (payment && payment.status === "completed") {
      const receipt = normalizeMpesaReceiptNumber(payment.mpesa_receipt_number);
      const adminSupabase = createAdminClient();
      const { data: receiptClaim, error: receiptClaimError } = receipt
        ? await adminSupabase
            .from("mpesa_settlement_receipts")
            .select("source, entity_id, provider, verification_method, transaction_id, amount")
            .eq("receipt_number", receipt)
            .maybeSingle()
        : { data: null, error: true };

      if (
        !receipt ||
        receiptClaimError ||
        !isVerifiedSettlementClaim(receiptClaim, {
          source: "tournament",
          entityId: payment.id,
          transactionIds: [payment.checkout_request_id, payment.merchant_request_id],
          amount: payment.amount,
        })
      ) {
        return NextResponse.json(
          { error: "Provider settlement record could not be confirmed." },
          { status: 503, headers: NO_CACHE_HEADERS }
        );
      }

      const tourney = await TournamentService.getAuthoritativeTournamentForPayment(payment.tournament_id);
      const participant = (tourney?.participants || []).find(
        (p) =>
          String(p.friend_id || "").trim().toLowerCase() ===
          String(payment.friend_id || "").trim().toLowerCase()
      );
      if (
        !tourney ||
        !amountsMatch(payment.amount, tourney.entry_fee_kes) ||
        !participant ||
        participant.payment_status !== "paid" ||
        !String(participant.payment_method || "").trim().toLowerCase().startsWith("mpesa") ||
        !amountsMatch(participant.amount_paid, payment.amount) ||
        (participant.user_id ?? null) !== (payment.user_id ?? null)
      ) {
        return NextResponse.json(
          { error: "Provider settlement does not match a paid tournament participant." },
          { status: 503, headers: NO_CACHE_HEADERS }
        );
      }

      const safeReceipt = isPaymentOwner
        ? receipt
        : `${receipt.slice(0, 3)}****${receipt.slice(-2)}`;

      return NextResponse.json(
        {
          status: "completed",
          receiptNumber: safeReceipt,
          resultCode: 0,
          resultDesc: "Provider-confirmed payment is registered",
          participant: sanitizeParticipant(participant),
        },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // 3. Query UnifiedPay only for a transaction linked to the stored tournament payment.
    const storedTransactionIds = [
      payment?.checkout_request_id,
      payment?.merchant_request_id,
    ]
      .filter(Boolean)
      .map((id) => String(id));
    if (checkoutRequestId && payment && !storedTransactionIds.includes(checkoutRequestId)) {
      return NextResponse.json(
        { error: "Checkout ID does not belong to this tournament payment." },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }
    const idToPoll = sanitizeTransactionId(
      payment?.checkout_request_id || payment?.merchant_request_id
    );
    // A v3 UUID with no merchant reference is our pre-provider reservation,
    // not a provider transaction ID. An unknown provider response cannot be
    // resolved by querying that local UUID or by sending another prompt.
    const isUnlinkedIntent = Boolean(payment && !payment.merchant_request_id &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(payment.checkout_request_id || "")));
    if (isUnlinkedIntent) {
      return NextResponse.json({ status: "pending", needsReconciliation: true,
        ...(isPaymentOwner ? { hasPriorAttempt: true, checkoutRequestId: payment!.checkout_request_id } : {}),
        resultDesc: "The payment reference is not linked. Do not pay again; contact support." }, { headers: NO_CACHE_HEADERS });
    }
    if (payment && idToPoll && mpesaClient.supportsIncomingStatusChecks()) {
      const liveStatus = await mpesaClient.checkIncomingPaymentStatus(
        idToPoll,
        payment.merchant_request_id || undefined
      );
      const expectedAmt = normalizePositiveAmount(payment.amount);
      const settledAmt = normalizePositiveAmount(liveStatus?.amount);
      const receipt = normalizeMpesaReceiptNumber(liveStatus?.receiptNumber);
      const tournament = await TournamentService.getAuthoritativeTournamentForPayment(payment.tournament_id);

      if (
        liveStatus?.isSuccess &&
        receipt &&
        settledAmt !== null &&
        expectedAmt !== null &&
        tournament &&
        amountsMatch(expectedAmt, tournament.entry_fee_kes) &&
        amountsMatch(settledAmt, expectedAmt)
      ) {
        const settlement: VerifiedMpesaSettlement = {
          provider: mpesaClient.getIncomingPaymentProvider(),
          verificationMethod: "provider_status_query",
          providerStatus: "completed",
          transactionId: idToPoll,
          checkoutRequestId: payment.checkout_request_id || undefined,
          merchantRequestId: payment.merchant_request_id || undefined,
          receiptNumber: receipt,
          amount: settledAmt,
          verifiedAt: new Date().toISOString(),
        };
        const confirmResult = await TournamentService.confirmTournamentPayment(
          idToPoll,
          settlement
        );
        if (!confirmResult.success) {
          return NextResponse.json(
            {
              status: "pending",
              needsReconciliation: true,
              ...(isPaymentOwner ? { hasPriorAttempt: true } : {}),
              ...(isPaymentOwner && payment.checkout_request_id
                ? { checkoutRequestId: payment.checkout_request_id }
                : {}),
              resultCode: 100,
              resultDesc:
                "The provider reports a payment, but the entry could not be recorded. Do not pay again; contact support with your receipt for reconciliation.",
            },
            { headers: NO_CACHE_HEADERS }
          );
        }

        await dispatchAdminWhatsAppAlert({
          eventType: "TOURNAMENT_REGISTRATION",
          listingTitle: tournament.title || "eFootball Tournament",
          username: `${payment.gamer_tag || "Player"} (PROVIDER CONFIRMED)`,
          buyerPhone: payment.phone_number || liveStatus.phoneNumber || "",
          amount: settledAmt,
          details: `Gamer Tag: ${payment.gamer_tag} | Friend ID: ${payment.friend_id} | M-Pesa Receipt: ${receipt} | Till 1572931`,
        }).catch(() => console.warn("Tournament payment alert failed."));

        return NextResponse.json(
          {
            status: "completed",
            receiptNumber: isPaymentOwner
              ? receipt
              : `${String(receipt).slice(0, 3)}****`,
            resultCode: 0,
            resultDesc: "Payment verified by the provider",
            participant: sanitizeParticipant(confirmResult.participant),
          },
          { headers: NO_CACHE_HEADERS }
        );
      }

      // A negative response, cancellation or timeout is not evidence that
      // funds were NOT collected. Never write 'failed' or invite a second
      // payment from a status query; retain the intent for reconciliation.
      const descLower = String(liveStatus?.resultDesc || "").toLowerCase();
      const providerReportedFailure = Boolean(
        liveStatus &&
        !liveStatus.isSuccess &&
        !descLower.includes("pending") &&
        (liveStatus.resultCode === 1037 ||
          descLower.includes("cancelled") ||
          descLower.includes("cancel") ||
          descLower.includes("rule limited") ||
          descLower.includes("timeout"))
      );
      if (providerReportedFailure) {
        return NextResponse.json(
          {
            status: "pending",
            needsReconciliation: true,
            ...(isPaymentOwner ? { hasPriorAttempt: true } : {}),
            resultCode: 100,
            resultDesc:
              "The provider did not confirm this prompt. Check your M-Pesa statement and contact support before any other payment; a timeout is not proof funds were not collected.",
            ...(isPaymentOwner && payment.checkout_request_id
              ? { checkoutRequestId: payment.checkout_request_id }
              : {}),
          },
          { headers: NO_CACHE_HEADERS }
        );
      }
    }

    // 4. Default state: an older 'failed' row can still settle on a later
    // provider success. No new STK prompt or wallet debit may replace it.
    return NextResponse.json(
      {
        status: "pending",
        resultCode: 100,
        resultDesc: payment
          ? "Payment has not been confirmed. Check your M-Pesa statement or contact support before another payment."
          : "No tournament M-Pesa payment record was found.",
        ...(payment?.status === "failed" ? { needsReconciliation: true } : {}),
        ...(isPaymentOwner ? { hasPriorAttempt: true } : {}),
        ...(isPaymentOwner && payment?.checkout_request_id
          ? { checkoutRequestId: payment.checkout_request_id }
          : {}),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch {
    console.error("Tournament payment status check failed.");
    return NextResponse.json(
      { error: "Failed to check tournament payment status" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
