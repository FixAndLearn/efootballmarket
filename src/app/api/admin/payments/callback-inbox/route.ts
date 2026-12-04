import { NextRequest, NextResponse } from "next/server";
import { requireAdminContext } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** The inbox is a reconciliation lead, never a payment or ownership proof. */
export async function GET(req: NextRequest) {
  const ctx = await requireAdminContext({ requireServiceRole: true });
  if ("error" in ctx) return ctx.error;
  if (process.env.MPESA_CALLBACK_INBOX_ENABLED !== "true") {
    return NextResponse.json({ error: "Callback inbox is disabled." }, { status: 404, headers });
  }
  const rawPage = req.nextUrl.searchParams.get("page") || "0";
  if (!/^(0|[1-9]\d{0,4})$/.test(rawPage)) return NextResponse.json({ error: "Invalid inbox page." }, { status: 400, headers });
  const page = Number(rawPage);
  try {
    const { data, error, count } = await ctx.admin.from("unlinked_mpesa_callback_inbox")
      .select("id,provider,checkout_request_id,merchant_request_id,reported_success,received_at", { count: "exact" })
      .order("received_at", { ascending: false }).order("id", { ascending: false }).range(page * 100, page * 100 + 99);
    if (error || !Array.isArray(data) || typeof count !== "number" || count < data.length) throw new Error("incomplete inbox");
    return NextResponse.json({ events: data, total: count, page, hasMore: (page + 1) * 100 < count, canRecover: ctx.isSuperAdmin }, { headers });
  } catch {
    return NextResponse.json({ error: "Callback inbox unavailable. Do not treat the queue as empty." }, { status: 503, headers });
  }
}

/** A super-admin may re-query a provider only after exact ledger-ID linkage.
 * No callback assertion, phone or amount can establish ownership. */
export async function POST(req: Request) {
  const ctx = await requireAdminContext({ requireServiceRole: true });
  if ("error" in ctx) return ctx.error;
  if (process.env.MPESA_CALLBACK_INBOX_ENABLED !== "true" || !ctx.isSuperAdmin) {
    return NextResponse.json({ error: "Recovery is unavailable." }, { status: 403, headers });
  }
  try {
    const { z } = await import("zod");
    const { mpesaClient } = await import("@/lib/mpesa/client");
    const { amountsMatch, normalizePositiveAmount, normalizeMpesaReceiptNumber } = await import("@/lib/mpesa/settlement");
    const { TournamentService } = await import("@/services/tournamentService");
    const parsed = z.object({ id: z.string().uuid() }).strict().safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid callback reference." }, { status: 400, headers });
    const eventResult = await ctx.admin.from("unlinked_mpesa_callback_inbox")
      .select("id,provider,checkout_request_id,merchant_request_id").eq("id", parsed.data.id).maybeSingle();
    if (eventResult.error) throw new Error("Callback unavailable");
    const event = eventResult.data;
    if (!event) return NextResponse.json({ error: "Callback reference not found." }, { status: 404, headers });
    const audit = await ctx.admin.rpc("record_unlinked_callback_review", { p_callback_id: event.id, p_actor_id: ctx.user.id });
    if (audit.error || !audit.data) throw new Error("Review could not be audited");
    if (!["paywave", "unifiedpay"].includes(event.provider) || event.provider !== mpesaClient.getIncomingPaymentProvider() || !mpesaClient.supportsIncomingStatusChecks()) {
      return NextResponse.json({ error: "This provider needs separate manual reconciliation. No settlement was attempted." }, { status: 409, headers });
    }
    const query = ctx.admin.from("tournament_payments").select("id,tournament_id,amount,status,checkout_request_id,merchant_request_id");
    const match = event.checkout_request_id
      ? await query.eq("checkout_request_id", event.checkout_request_id).maybeSingle()
      : await query.eq("merchant_request_id", event.merchant_request_id).maybeSingle();
    if (match.error) throw new Error("Payment lookup unavailable");
    const payment = match.data;
    if (!payment || !payment.checkout_request_id || !payment.merchant_request_id ||
        (event.checkout_request_id && event.checkout_request_id !== payment.checkout_request_id) ||
        (event.merchant_request_id && event.merchant_request_id !== payment.merchant_request_id) ||
        !["pending", "completed"].includes(payment.status)) {
      return NextResponse.json({ error: "Exact tournament payment linkage is unavailable. Do not infer ownership; reconcile with the provider." }, { status: 409, headers });
    }
    const status = await mpesaClient.checkIncomingPaymentStatus(payment.checkout_request_id, payment.merchant_request_id);
    const amount = normalizePositiveAmount(status?.amount);
    const expected = normalizePositiveAmount(payment.amount);
    const receipt = normalizeMpesaReceiptNumber(status?.receiptNumber);
    const tournament = await TournamentService.getAuthoritativeTournamentForPayment(payment.tournament_id);
    if (!status?.isSuccess || !receipt || amount === null || expected === null || !tournament ||
        !amountsMatch(amount, expected) || !amountsMatch(expected, tournament.entry_fee_kes)) {
      return NextResponse.json({ error: "Provider settlement is not independently confirmed. Retain the reservation and reconcile; do not request another payment." }, { status: 409, headers });
    }
    const result = await TournamentService.confirmTournamentPayment(payment.checkout_request_id, {
      provider: event.provider, verificationMethod: "provider_status_query", providerStatus: "completed",
      transactionId: payment.checkout_request_id, checkoutRequestId: payment.checkout_request_id,
      merchantRequestId: payment.merchant_request_id, receiptNumber: receipt, amount, verifiedAt: new Date().toISOString(),
    });
    if (!result.success) return NextResponse.json({ error: "Provider reports payment but settlement could not be applied. Reconcile; do not pay again." }, { status: 409, headers });
    return NextResponse.json({ message: "Provider-confirmed tournament settlement recorded or already present." }, { headers });
  } catch {
    return NextResponse.json({ error: "Recovery could not be confirmed. Check the ledger and provider before retrying; do not request another payment." }, { status: 503, headers });
  }
}
