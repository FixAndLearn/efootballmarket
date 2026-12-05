import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";

const adminPaymentActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reject_manual_payment"),
    orderId: z.string().uuid(),
    reason: z.string().trim().min(3).max(300).optional(),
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
      // A buyer-entered receipt may be wrong even when an independent STK
      // request is still pending. Marking every pending payment as failed from
      // this order-level shortcut can discard provider evidence and prompt a
      // second transfer. Preserve the claim until statement reconciliation.
      return NextResponse.json({
        error: "Receipt rejection is paused. Reconcile the Till statement and all provider attempts first; do not mark an in-flight payment failed or ask the buyer to pay again.",
      }, { status: 409 });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Admin payment operation failed" },
      { status: 500 }
    );
  }
}
