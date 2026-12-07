import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { statementEvidenceSchema } from "@/lib/security/statementEvidence";

export const dynamic = "force-dynamic";

const adminPaymentActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reject_manual_payment"),
    orderId: z.string().uuid(),
    reason: z.string().trim().min(3).max(300).optional(),
    statementReference: statementEvidenceSchema.shape.statementReference,
    statementOutcome: statementEvidenceSchema.shape.statementOutcome,
    evidenceNote: statementEvidenceSchema.shape.evidenceNote,
  }),
]);

export async function GET() {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin: adminSupabase } = ctx;

    // This is an operator review queue, not proof that money was or was not
    // collected. Pending provider attempts must remain visible even when the
    // linked order was cancelled. Exact counts expose any capped results.
    const orderFields = "id, order_number, status, total_amount, currency, created_at, buyer_id, seller_id, listing:listings!listing_id(id, title), buyer:profiles!buyer_id(username, phone_number), seller:profiles!seller_id(username, phone_number)";
    const [ordersResult, pendingPaymentsResult, recentPaymentsResult, receiptsResult] = await Promise.all([
      adminSupabase.from("orders").select(orderFields, { count: "exact" })
        .eq("status", "payment_pending").order("created_at", { ascending: false }).limit(50),
      adminSupabase.from("payments")
        .select("id, order_id, status, amount, currency, checkout_request_id, merchant_request_id, raw_callback, created_at", { count: "exact" })
        .in("status", ["pending", "processing"]).order("created_at", { ascending: false }).limit(60),
      adminSupabase.from("payments")
        .select("id, order_id, amount, currency, phone_number, mpesa_receipt_number, checkout_request_id, status, result_desc, created_at, order:orders(id, order_number, status, buyer:profiles!buyer_id(username))", { count: "exact" })
        .order("created_at", { ascending: false }).limit(100),
      adminSupabase.from("mpesa_settlement_receipts").select("*", { count: "exact" })
        .order("verified_at", { ascending: false }).limit(100),
    ]);

    const results = [ordersResult, pendingPaymentsResult, recentPaymentsResult, receiptsResult];
    if (results.some((result) => result.error || !Array.isArray(result.data) ||
      typeof result.count !== "number" || result.count < result.data.length)) {
      throw new Error("Payment review data is unavailable or incomplete. Do not treat the queue as clear.");
    }
    const pendingPayments = pendingPaymentsResult.data || [];
    const visibleOrders = new Map((ordersResult.data || []).map((order: any) => [order.id, order]));
    const missingOrderIds = Array.from(new Set(pendingPayments.map((p: any) => p.order_id)
      .filter((id: unknown): id is string => typeof id === "string" && !visibleOrders.has(id))));
    if (missingOrderIds.length) {
      const extraOrders = await adminSupabase.from("orders").select(orderFields, { count: "exact" })
        .in("id", missingOrderIds);
      if (extraOrders.error || !Array.isArray(extraOrders.data) ||
          extraOrders.count !== missingOrderIds.length || extraOrders.data.length !== missingOrderIds.length) {
        throw new Error("Could not load every order linked to the visible payment attempts. Do not treat the queue as clear.");
      }
      for (const order of extraOrders.data) visibleOrders.set(order.id, order);
    }

    const attemptsByOrder = new Map<string, any[]>();
    const unlinkedPayments: any[] = [];
    for (const payment of pendingPayments) {
      if (!payment.order_id) { unlinkedPayments.push(payment); continue; }
      const attempts = attemptsByOrder.get(payment.order_id) || [];
      attempts.push(payment);
      attemptsByOrder.set(payment.order_id, attempts);
    }
    const enrichedPendingOrders = Array.from(visibleOrders.values()).map((order: any) => {
      const attempts = attemptsByOrder.get(order.id) || [];
      const claim = attempts.find((p) => p.raw_callback?.buyer_submitted_receipt || p.raw_callback?.receipt_code);
      return {
        ...order,
        listing: Array.isArray(order.listing) ? order.listing[0] : order.listing,
        buyer: Array.isArray(order.buyer) ? order.buyer[0] : order.buyer,
        seller: Array.isArray(order.seller) ? order.seller[0] : order.seller,
        pendingAttempts: attempts,
        pendingAttemptCount: attempts.length,
        submittedReceipt: claim?.raw_callback?.buyer_submitted_receipt || claim?.raw_callback?.receipt_code || null,
      };
    }).sort((a: any, b: any) => Number(Boolean(b.submittedReceipt)) - Number(Boolean(a.submittedReceipt)) ||
      Date.parse(b.created_at) - Date.parse(a.created_at));

    const recentPayments = (recentPaymentsResult.data || []).map((payment: any) => {
      const order = Array.isArray(payment.order) ? payment.order[0] : payment.order;
      const buyer = Array.isArray(order?.buyer) ? order.buyer[0] : order?.buyer;
      return { ...payment, order, buyer };
    });
    const settlementReceipts = receiptsResult.data || [];
    const totalSettledKes = settlementReceipts.reduce((sum: number, receipt: any) => sum + Number(receipt.amount || 0), 0);

    return NextResponse.json({
      pendingOrders: enrichedPendingOrders,
      unlinkedPayments,
      recentPayments,
      settlementReceipts,
      summary: {
        pendingOrdersCount: ordersResult.count,
        pendingAttemptsCount: pendingPaymentsResult.count,
        submittedClaimsCount: enrichedPendingOrders.filter((order: any) => Boolean(order.submittedReceipt)).length,
        settlementReceiptsCount: receiptsResult.count,
        totalSettledKes,
        truncated: {
          orders: ordersResult.count! > ordersResult.data!.length,
          pendingAttempts: pendingPaymentsResult.count! > pendingPayments.length,
          recentPayments: recentPaymentsResult.count! > recentPayments.length,
          receipts: receiptsResult.count! > settlementReceipts.length,
        },
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { error: "Payment review data is unavailable or incomplete. Do not treat the queue as clear." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const adminSupabase = ctx.admin;
    const json = await req.json();
    if ((json as any)?.action === "approve_manual_payment") {
      return NextResponse.json(
        {
          error:
            "Manual receipt claims cannot unlock escrow. Only a provider-confirmed settlement with a matching receipt and amount can mark payment successful.",
        },
        { status: 409 }
      );
    }

    const parsed = adminPaymentActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request parameters", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    if (payload.action === "reject_manual_payment") {
      // Statement-backed operator reconciliation (reopened 2026-12-07). The
      // buyer's entered receipt may be wrong even when an in-flight provider
      // attempt still exists, so rejection is limited to demonstrably dead
      // buyer claims, with super-admin sign-off and a recorded Till check.
      // Provider attempts (rows with checkout/merchant request IDs, or any
      // pending/processing status) are never touched.
      if (!ctx.isSuperAdmin) {
        return NextResponse.json(
          { error: "Only a super admin may reject a receipt. Reconcile the Till statement, then ask a super admin to record it." },
          { status: 403 }
        );
      }

      const orderId = payload.orderId;

      const { data: settled, error: settledError } = await adminSupabase
        .from("payments")
        .select("id")
        .eq("order_id", orderId)
        .eq("status", "completed")
        .limit(1);
      if (settledError || (settled && settled.length > 0)) {
        return NextResponse.json(
          { error: settledError
              ? "Could not verify whether this order has a settled payment. Nothing was rejected."
              : "A completed payment exists for this order. Do not reject anything; reconcile the ledger." },
          { status: settledError ? 503 : 409 }
        );
      }

      // Buyer claims are rows carrying a buyer-submitted receipt marker. Rows
      // with provider request IDs or a still-open status are preserved.
      const { data: claims, error: claimsError } = await adminSupabase
        .from("payments")
        .select("id, order_id, raw_callback, status")
        .eq("order_id", orderId)
        .in("status", ["pending", "processing"])
        .is("checkout_request_id", null)
        .is("merchant_request_id", null)
        .limit(20);
      if (claimsError) {
        return NextResponse.json({ error: "Could not verify the payment attempts for this order. Nothing was rejected." }, { status: 503 });
      }
      const buyerClaims = (claims || []).filter((p: any) =>
        Boolean(p?.raw_callback?.buyer_submitted_receipt || p?.raw_callback?.receipt_code)
      );
      if (buyerClaims.length === 0) {
        return NextResponse.json({
          error: "No buyer-submitted receipt claims were rejected: nothing matched (or a provider attempt is still open). Reconcile the Till statement and provider first.",
        }, { status: 409 });
      }

      const claimIds = buyerClaims.map((p: any) => p.id);
      const { error: updateError, data: updated } = await adminSupabase
        .from("payments")
        .update({
          status: "failed",
          result_code: null,
          result_desc: `Rejected by super admin after Till statement reconciliation ${payload.statementReference}: ${payload.evidenceNote}`,
          completed_at: new Date().toISOString(),
        })
        .in("id", claimIds)
        .in("status", ["pending", "processing"])
        .is("checkout_request_id", null)
        .is("merchant_request_id", null)
        .select("id");
      if (updateError) {
        console.warn("reject_manual_payment: update failed", updateError.code);
        return NextResponse.json({ error: "Could not mark the claim rows failed. Nothing was changed; check the ledger." }, { status: 503 });
      }

      await writeAdminAuditLog(adminSupabase, {
        actorId: ctx.user.id,
        actorEmail: ctx.user.email,
        action: "ADMIN_REJECT_MANUAL_PAYMENT",
        resourceType: "orders",
        resourceId: orderId,
        changes: {
          rejected_claim_rows: updated?.length ?? claimIds.length,
          statement_reference: payload.statementReference,
          statement_outcome: payload.statementOutcome,
          evidence_note: payload.evidenceNote,
          operator_reason: payload.reason || null,
        },
        req,
      });

      return NextResponse.json({
        success: true,
        message: `Rejected ${updated?.length ?? claimIds.length} buyer receipt claim(s) after Till statement reconciliation (${payload.statementReference}). Provider attempts were not touched.`,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Admin payment operation failed" },
      { status: 500 }
    );
  }
}
