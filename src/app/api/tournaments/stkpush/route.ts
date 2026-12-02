import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mpesaClient } from "@/lib/mpesa/client";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { TournamentService } from "@/services/tournamentService";

export const dynamic = "force-dynamic";
const schema = z.object({
  tournament_id: z.string().uuid(),
  gamer_tag: z.string().trim().min(1).max(60),
  friend_id: z.string().trim().min(1).max(40),
  phone_number: z.string().min(9).max(24),
});
const noStore = { "Cache-Control": "no-store" };
const ambiguous = "The payment request may have started. Do not pay again; contact support to reconcile it.";

/** The flag defaults OFF. Enabling also requires the guarded v3 DB migration. */
export async function POST(req: NextRequest) {
  if (process.env.TOURNAMENT_MPESA_V3_ENABLED !== "true" || process.env.MPESA_CALLBACK_INBOX_ENABLED !== "true") {
    return NextResponse.json({ error: "New tournament M-Pesa prompts are paused while earlier payments are reconciled. Do not pay again; check any earlier payment status or contact support. No new prompt was sent.", code: "TOURNAMENT_STK_PAUSED" }, { status: 409, headers: noStore });
  }
  try {
    const rate = await checkRateLimit(`tourney_stk_v3:${getClientIp(req)}`, 8, 60000);
    if (!rate.success) return NextResponse.json({ error: "Too many requests. No new prompt was sent." }, { status: 429, headers: noStore });
    const server = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await server.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Sign in to register for a tournament." }, { status: 401, headers: noStore });
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid registration details. No payment was started." }, { status: 400, headers: noStore });
    const phone = normalizePhoneNumber(parsed.data.phone_number);
    if (!phone.isValid || !/^254[17]\d{8}$/.test(phone.digits)) return NextResponse.json({ error: "Enter a valid Kenyan M-Pesa phone number." }, { status: 400, headers: noStore });
    // Only providers with an independent status check and protected webhook are
    // eligible for this tentative rollout. Daraja is intentionally excluded.
    const provider = mpesaClient.getIncomingPaymentProvider();
    const secret = provider === "paywave" ? process.env.PAYWAVE_WEBHOOK_SECRET : provider === "unifiedpay" ? process.env.UNIFIEDPAY_WEBHOOK_SECRET : "";
    if (!hasServiceRoleKey() || !secret?.trim() || !mpesaClient.isIncomingProviderConfigured() || !mpesaClient.supportsIncomingStatusChecks()) {
      return NextResponse.json({ error: "Secure tournament payments are not configured. No prompt was sent." }, { status: 503, headers: noStore });
    }
    const admin = createAdminClient();
    const inbox = await admin.rpc("unlinked_callback_inbox_ready");
    if (inbox.error || inbox.data !== true) {
      return NextResponse.json({ error: "Callback recovery is unavailable. No prompt was sent." }, { status: 503, headers: noStore });
    }
    const { data: tournament, error } = await admin.from("tournaments").select("id, entry_fee_kes").eq("id", parsed.data.tournament_id).maybeSingle();
    const fee = Number(tournament?.entry_fee_kes);
    if (error || !tournament || !Number.isSafeInteger(fee) || fee <= 0) {
      return NextResponse.json({ error: "Tournament entry fee cannot be verified. No prompt was sent." }, { status: 409, headers: noStore });
    }
    let intent;
    try {
      intent = await TournamentService.prepareTournamentMpesaIntent({ tournamentId: parsed.data.tournament_id, userId: user.id,
        gamerTag: parsed.data.gamer_tag, friendId: parsed.data.friend_id, phoneNumber: phone.digits, expectedFee: fee });
    } catch {
      return NextResponse.json({ error: "A reservation could not be confirmed. No prompt was sent by this request; contact support before retrying." }, { status: 409, headers: noStore });
    }
    // Exactly this invocation can send once; a retry cannot acquire another
    // reservation, even after a timeout or a response lost in transit.
    try {
      const response = await mpesaClient.initiateStkPush({ phoneNumber: phone.digits, amount: fee,
        orderNumber: intent.payment.checkout_request_id!, description: "Tournament entry" });
      if (response.ResponseCode !== "0" || !response.CheckoutRequestID || !response.MerchantRequestID) throw new Error("Invalid provider response");
      const linked = await TournamentService.attachTournamentPaymentRequestIds(intent.payment, response.CheckoutRequestID, response.MerchantRequestID);
      return NextResponse.json({ status: "pending", checkoutRequestId: linked.checkout_request_id, customerMessage: "Check your phone for the M-Pesa prompt. Do not pay twice." }, { headers: noStore });
    } catch {
      // Never delete a reservation or retry a provider call after an ambiguous
      // response. The UUID is an internal reference, not a provider status ID.
      return NextResponse.json({ status: "pending", needsReconciliation: true, reference: intent.payment.checkout_request_id, error: ambiguous }, { status: 202, headers: noStore });
    }
  } catch {
    return NextResponse.json({ error: "Could not start tournament registration. Contact support before retrying if you received a prompt." }, { status: 503, headers: noStore });
  }
}
