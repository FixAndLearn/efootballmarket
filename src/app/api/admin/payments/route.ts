import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";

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

    const [ordersResult, pendingPaymentsResult, recentPaymentsResult, receiptsResult] = await Promise.all([
      adminSupabase
        .from("orders")
        .select(
          "id, order_number, status, total_amount, currency, created_at, buyer_id, seller_id, listing:listings(id, title), buyer:profiles!buyer_id(username, phone_number), seller:profiles!seller_id(username, phone_number)"
        )
        .eq("status", "payment_pending")
        .order("created_at", { ascending: false })
        .limit(50),
      adminSupabase
        .from("payments")
        .select("*")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(60),
      adminSupabase
        .from("payments")
        .select(
          "id, order_id, buyer_id, amount, currency, phone_number, mpesa_receipt_number, checkout_request_id, status, result_desc, created_at, updated_at, order:orders(id, order_number, status), buyer:profiles!payments_buyer_id_fkey(username)"
        )
        .order("created_at", { ascending: false })
        .limit(100),
      adminSupabase
        .from("mpesa_settlement_receipts")
        .select("*")
        .order("verified_at", { ascending: false })
        .limit(100),
    ]);

    if (ordersResult.error || pendingPaymentsResult.error) {
      throw ordersResult.error || pendingPaymentsResult.error;
    }
    const pendingOrders = ordersResult.data;
    const pendingPayments = pendingPaymentsResult.data;

    const paymentByOrder = new Map<string, any>();
    for (const p of pendingPayments || []) {
      if (p.order_id && !paymentByOrder.has(p.order_id)) {
        paymentByOrder.set(p.order_id, p);
      }
    }

    const enrichedPendingOrders = (pendingOrders || [])
      .map((o: any) => {
        const pay = paymentByOrder.get(o.id) || null;
        const submittedReceipt =
          pay?.raw_callback?.buyer_submitted_receipt ||
          pay?.raw_callback?.receipt_code ||
          null;
        return {
          ...o,
          listing: Array.isArray(o.listing) ? o.listing[0] : o.listing,
          buyer: Array.isArray(o.buyer) ? o.buyer[0] : o.buyer,
          seller: Array.isArray(o.seller) ? o.seller[0] : o.seller,
          pendingPayment: pay,
          submittedReceipt,
        };
      })
      .sort((a: any, b: any) => {
        if (a.submittedReceipt && !b.submittedReceipt) return -1;
        if (!a.submittedReceipt && b.submittedReceipt) return 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });

    const recentPayments = (recentPaymentsResult.data || []).map((p: any) => ({
      ...p,
      order: Array.isArray(p.order) ? p.order[0] : p.order,
      buyer: Array.isArray(p.buyer) ? p.buyer[0] : p.buyer,
    }));

    const settlementReceipts = receiptsResult.data || [];

    const totalSettledKes = settlementReceipts.reduce(
      (sum: number, r: any) => sum + Number(r.amount || 0),
      0
    );

    return NextResponse.json(
      {
        pendingOrders: enrichedPendingOrders,
        recentPayments,
        settlementReceipts,
        summary: {
          pendingOrdersCount: enrichedPendingOrders.length,
          submittedClaimsCount: enrichedPendingOrders.filter((o: any) => Boolean(o.submittedReceipt)).length,
          settlementReceiptsCount: settlementReceipts.length,
          totalSettledKes,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load pending marketplace payment queue" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin: adminSupabase } = ctx;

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
      const { orderId, reason } = payload;
      const { data: order } = await adminSupabase
        .from("orders")
        .select("id, order_number, buyer_id")
        .eq("id", orderId)
        .maybeSingle();

      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }

      const { data: rejectedPayment, error: rejectError } = await adminSupabase
        .from("payments")
        .update({
          status: "failed",
          result_desc: reason || "Receipt did not match Till 1572931 statement",
        })
        .eq("order_id", orderId)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();

      if (rejectError) throw rejectError;
      if (!rejectedPayment) {
        return NextResponse.json(
          { error: "No pending payment claim was changed. Refresh the queue before retrying." },
          { status: 409 }
        );
      }

      await writeAdminAuditLog(adminSupabase, {
        actorId: user.id,
        actorEmail: user.email,
        action: "PAYMENT_CLAIM_REJECTED",
        resourceType: "orders",
        resourceId: order.id,
        changes: { order_number: order.order_number, reason: reason || null },
        req,
      });

      const { error: notificationError } = await adminSupabase.from("notifications").insert({
        recipient_id: order.buyer_id,
        type: "order_update",
        title: `Receipt Verification Update (#${order.order_number})`,
        message:
          reason ||
          "We could not match the submitted M-Pesa receipt code on Safaricom Till 1572931. Please double-check your SMS code or pay via STK Push.",
        action_url: `/orders/${order.id}`,
        is_read: false,
      });
      if (notificationError) {
        console.warn("Rejected receipt notification was not recorded:", notificationError.message);
      }

      return NextResponse.json({
        success: true,
        message: `Rejected unverified receipt on Order #${order.order_number}.`,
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
