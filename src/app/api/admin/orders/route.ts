import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin } = ctx;

    const params = req.nextUrl.searchParams;
    const filter = params.get("filter") || "all";
    const rawPage = params.get("page") || "0";
    const allowed = ["all", "refund_pending", "in_escrow", "disputed", "ready_release", "stale_pending", "completed", "cancelled"];
    if ([...params.keys()].some((key) => !["filter", "page"].includes(key)) ||
        new Set(params.keys()).size !== params.size || !allowed.includes(filter) ||
        !/^\d{1,5}$/.test(rawPage) || Number(rawPage) > 10_000 ||
        (filter !== "refund_pending" && Number(rawPage) !== 0)) {
      return NextResponse.json({ error: "Invalid order filter or page." }, { status: 400 });
    }
    const page = Number(rawPage);
    const refundPageSize = 100;
    // Refunds cannot be derived from the 200 most recent orders: a months-old
    // refund_pending escrow is still due. Page the actual escrow queue and
    // obtain an exact count, then fetch its corresponding orders by ID.
    const refundQuery = admin.from("escrow_accounts")
      .select(filter === "refund_pending" ? "*" : "id", { count: "exact", head: filter !== "refund_pending" })
      .eq("escrow_state", "refund_pending");
    const [refundRes, allOrdersRes] = await Promise.all([
      filter === "refund_pending" ? refundQuery.order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(page * refundPageSize, (page + 1) * refundPageSize - 1) : refundQuery,
      admin.from("orders").select("id", { count: "exact", head: true }),
    ]);
    if (refundRes.error || allOrdersRes.error || refundRes.count === null || allOrdersRes.count === null ||
        (filter === "refund_pending" && !Array.isArray(refundRes.data))) {
      throw refundRes.error || allOrdersRes.error || new Error("Order queue count unavailable");
    }
    const refundRows = filter === "refund_pending" ? refundRes.data || [] : [];
    const refundIds = refundRows.map((row: any) => row.order_id);
    const orderColumns = "id, order_number, listing_id, buyer_id, seller_id, total_amount, platform_fee, seller_net_amount, currency, status, order_type, swap_summary, created_at, updated_at, listing:listings!listing_id(id, title, platform, price, screenshots), buyer:profiles!buyer_id(id, username, phone_number), seller:profiles!seller_id(id, username, phone_number)";

    const [ordersRes, escrowsRes, disputesRes, paymentsRes] = await Promise.all([
      filter === "refund_pending"
        ? refundIds.length ? admin.from("orders").select(orderColumns).in("id", refundIds)
          : Promise.resolve({ data: [], error: null })
        : admin.from("orders").select(orderColumns).order("created_at", { ascending: false }).limit(200),
      filter === "refund_pending" ? Promise.resolve(refundRes)
        : admin.from("escrow_accounts").select("*").order("updated_at", { ascending: false }).limit(250),
      admin.from("disputes").select("id, order_id, status, reason, created_at")
        .in("status", ["open", "under_review"]),
      admin.from("payments").select("id, order_id, status, mpesa_receipt_number, amount, created_at")
        .order("created_at", { ascending: false }).limit(300),
    ]);

    if (ordersRes.error || escrowsRes.error || disputesRes.error || paymentsRes.error ||
        !Array.isArray(ordersRes.data) || !Array.isArray(escrowsRes.data) ||
        !Array.isArray(disputesRes.data) || !Array.isArray(paymentsRes.data) ||
        (filter === "refund_pending" && ordersRes.data.length !== refundRows.length)) {
      throw ordersRes.error || escrowsRes.error || disputesRes.error || paymentsRes.error ||
        new Error("Order queue could not be joined completely");
    }

    const escrowByOrder = new Map<string, any>();
    for (const e of escrowsRes.data || []) {
      escrowByOrder.set(e.order_id, e);
    }

    const openDisputeByOrder = new Map<string, any>();
    for (const d of disputesRes.data || []) {
      openDisputeByOrder.set(d.order_id, d);
    }

    const latestPaymentByOrder = new Map<string, any>();
    for (const p of paymentsRes.data || []) {
      if (p.order_id && !latestPaymentByOrder.has(p.order_id)) {
        latestPaymentByOrder.set(p.order_id, p);
      }
    }

    const nowMs = Date.now();
    const refundOrder = new Map(refundIds.map((id: string, index: number) => [id, index]));
    const orders = (ordersRes.data || []).map((o: any) => {
      const escrow = escrowByOrder.get(o.id) || null;
      const openDispute = openDisputeByOrder.get(o.id) || null;
      const latestPayment = latestPaymentByOrder.get(o.id) || null;
      const ageHours = (nowMs - new Date(o.created_at).getTime()) / (1000 * 60 * 60);
      const isStalePending = o.status === "payment_pending" && ageHours > 24;
      const inspectionExpired = Boolean(
        ["seller_delivered", "buyer_reviewing"].includes(o.status) &&
          escrow?.inspection_deadline &&
          new Date(escrow.inspection_deadline).getTime() < nowMs &&
          !openDispute
      );
      const recallExpired = Boolean(
        o.status === "recall_window" &&
          escrow?.recall_deadline &&
          new Date(escrow.recall_deadline).getTime() < nowMs &&
          !openDispute
      );

      return {
        ...o,
        listing: Array.isArray(o.listing) ? o.listing[0] : o.listing,
        buyer: Array.isArray(o.buyer) ? o.buyer[0] : o.buyer,
        seller: Array.isArray(o.seller) ? o.seller[0] : o.seller,
        escrow,
        openDispute,
        latestPayment,
        isStalePending,
        inspectionExpired,
        recallExpired,
      };
    }).sort((a: any, b: any) => filter === "refund_pending"
      ? (refundOrder.get(a.id) ?? 0) - (refundOrder.get(b.id) ?? 0) : 0);

    const summary = {
      totalOrders: allOrdersRes.count,
      countScope: filter === "refund_pending" ? "refund_page" : "recent_orders",
      recentOrdersShown: filter === "refund_pending" ? null : orders.length,
      paymentPending: orders.filter((o: any) => o.status === "payment_pending").length,
      stalePending: orders.filter((o: any) => o.isStalePending).length,
      inEscrow: orders.filter((o: any) =>
        ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window"].includes(o.status)
      ).length,
      disputed: orders.filter((o: any) => o.status === "disputed").length,
      refundPending: refundRes.count,
      readyToRelease: orders.filter((o: any) => o.inspectionExpired || o.recallExpired).length,
      completed: orders.filter((o: any) => o.status === "completed").length,
    };

    let filteredOrders = orders;
    if (filter === "refund_pending") {
      filteredOrders = orders.filter((o: any) => o.escrow?.escrow_state === "refund_pending");
    } else if (filter === "in_escrow") {
      filteredOrders = orders.filter((o: any) =>
        ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window"].includes(o.status)
      );
    } else if (filter === "stale_pending") {
      filteredOrders = orders.filter((o: any) => o.isStalePending || o.status === "payment_pending");
    } else if (filter === "ready_release") {
      filteredOrders = orders.filter((o: any) => o.inspectionExpired || o.recallExpired);
    } else if (filter !== "all") {
      filteredOrders = orders.filter((o: any) => o.status === filter);
    }

    return NextResponse.json(
      { orders: filteredOrders, summary, page, pageSize: filter === "refund_pending" ? refundPageSize : null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("GET /api/admin/orders error:", err?.message);
    return NextResponse.json({ error: "Could not load orders & escrow monitor." }, { status: 500 });
  }
}

const orderActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_refund_completed"),
    orderId: z.string().uuid(),
    refundReference: z.string().trim().min(4, "Enter an M-Pesa refund transaction reference").max(64),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("cancel_abandoned_order"),
    orderId: z.string().uuid(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("release_expired_escrow"),
    orderId: z.string().uuid(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin } = ctx;

    const json = await req.json().catch(() => null);
    const parsed = orderActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid order action payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    if (payload.action === "mark_refund_completed") {
      const cleanRef = payload.refundReference.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{4,64}$/.test(cleanRef)) {
        return NextResponse.json({ error: "Enter the exact M-Pesa refund receipt code (4–64 letters, numbers, hyphens or underscores)." }, { status: 400 });
      }

      // The operator has already performed and verified the external transfer.
      // A single service-only RPC now moves the reserve, escrow state, ledger
      // entry, buyer notice and audit together. No best-effort wallet writes.
      const { data: amount, error } = await admin.rpc("complete_manual_buyer_refund", {
        p_order_id: payload.orderId,
        p_admin_id: user.id,
        p_refund_reference: cleanRef,
        p_note: payload.note || null,
      });
      if (error) {
        console.warn("Manual refund ledger completion failed:", error.code);
        if (error.code === "23505" || /state changed|not found|insufficient|no valid held reserve|do not match/i.test(error.message)) {
          return NextResponse.json({ error: "Refund ledger or reference changed. Check the escrow, receipt and audit before retrying; do not send the transfer again." }, { status: 409 });
        }
        return NextResponse.json({ error: "Refund ledger completion could not be confirmed. Inspect the escrow and audit before retrying; do not resend the transfer." }, { status: 503 });
      }
      if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        return NextResponse.json({ error: "Refund ledger response was incomplete. Check the escrow and audit before retrying; do not resend the transfer." }, { status: 503 });
      }
      return NextResponse.json({ success: true, message: `Refund receipt ${cleanRef} recorded for this order.`, amount: Number(amount) });
    }

    if (payload.action === "cancel_abandoned_order") {
      // Even a missing payment row does not disprove an unclaimed Manual Till
      // transfer. An admin click must not resell the account or cancel its
      // escrow until an external statement-backed reconciliation is available.
      return NextResponse.json({
        error: "Order cancellation is paused. Reconcile the Till statement, any STK callbacks and buyer receipts before changing this order or its listing.",
      }, { status: 409 });
    }

    if (payload.action === "release_expired_escrow") {
      // Reopened 2026-12-04 for the held remainder only. The atomic
      // release_escrow_remainder RPC plus the guard_escrow_release_proof trigger
      // require a recall_window order whose deadline has elapsed with no open
      // claim or dispute, so this shortcut can no longer pay 100% early or
      // bypass the 80/20 recall hold. Earlier stages release via buyer confirmation.
      const { data: order } = await admin
        .from("orders")
        .select("id, order_number, status")
        .eq("id", payload.orderId)
        .maybeSingle();
      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }
      if (order.status !== "recall_window") {
        return NextResponse.json(
          { error: `Order #${order.order_number} is in ${order.status}. Only the held remainder of a recall_window order can be released here; earlier stages release through buyer confirmation.` },
          { status: 409 }
        );
      }
      const { error: remErr } = await admin.rpc("release_escrow_remainder", {
        p_order_id: order.id,
        p_performed_by: user.id,
      });
      if (remErr) {
        return NextResponse.json({ error: remErr.message }, { status: 409 });
      }
      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ADMIN_ESCROW_RELEASE",
        resourceType: "orders",
        resourceId: order.id,
        changes: { order_number: order.order_number, previous_status: order.status },
        req,
      });
      return NextResponse.json({
        success: true,
        message: `Held remainder released for Order #${order.order_number}.`,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/admin/orders error:", err?.message);
    return NextResponse.json({ error: err?.message || "Order action failed" }, { status: 500 });
  }
}
