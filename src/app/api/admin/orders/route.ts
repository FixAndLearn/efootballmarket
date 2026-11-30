import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { revalidatePath } from "next/cache";
import { revalidatePublicHomepageCache } from "@/lib/cache/publicHomepageCache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin } = ctx;

    const filter = req.nextUrl.searchParams.get("filter") || "all";

    const [ordersRes, escrowsRes, disputesRes, paymentsRes] = await Promise.all([
      admin
        .from("orders")
        .select(
          "id, order_number, listing_id, buyer_id, seller_id, total_amount, platform_fee, seller_net_amount, currency, status, order_type, swap_summary, created_at, updated_at, listing:listings(id, title, platform, price, screenshots), buyer:profiles!buyer_id(id, username, phone_number), seller:profiles!seller_id(id, username, phone_number)"
        )
        .order("created_at", { ascending: false })
        .limit(200),
      admin
        .from("escrow_accounts")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(250),
      admin
        .from("disputes")
        .select("id, order_id, status, reason, created_at")
        .in("status", ["open", "under_review"]),
      admin
        .from("payments")
        .select("id, order_id, status, mpesa_receipt_number, amount, created_at")
        .order("created_at", { ascending: false })
        .limit(300),
    ]);

    if (ordersRes.error) throw ordersRes.error;
    if (escrowsRes.error) throw escrowsRes.error;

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
    });

    const summary = {
      totalOrders: orders.length,
      paymentPending: orders.filter((o: any) => o.status === "payment_pending").length,
      stalePending: orders.filter((o: any) => o.isStalePending).length,
      inEscrow: orders.filter((o: any) =>
        ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window"].includes(o.status)
      ).length,
      disputed: orders.filter((o: any) => o.status === "disputed").length,
      refundPending: orders.filter((o: any) => o.escrow?.escrow_state === "refund_pending").length,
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
      { orders: filteredOrders, summary },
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
      const cleanRef = payload.refundReference
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 64);

      if (cleanRef.length < 4) {
        return NextResponse.json({ error: "Enter a valid M-Pesa refund code." }, { status: 400 });
      }

      const { data: order } = await admin
        .from("orders")
        .select("id, order_number, buyer_id, seller_id, total_amount, seller_net_amount, status")
        .eq("id", payload.orderId)
        .maybeSingle();

      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }

      const { data: escrow } = await admin
        .from("escrow_accounts")
        .select("*")
        .eq("order_id", payload.orderId)
        .maybeSingle();

      if (!escrow || escrow.escrow_state !== "refund_pending") {
        return NextResponse.json(
          { error: "This escrow account is not in refund_pending state." },
          { status: 409 }
        );
      }

      const nowIso = new Date().toISOString();
      const { data: updatedEscrow, error: escrowUpdateErr } = await admin
        .from("escrow_accounts")
        .update({
          escrow_state: "refunded",
          refunded_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", escrow.id)
        .eq("escrow_state", "refund_pending")
        .select("id")
        .maybeSingle();

      if (escrowUpdateErr || !updatedEscrow) {
        return NextResponse.json(
          { error: "Escrow refund state changed concurrently; refresh and retry." },
          { status: 409 }
        );
      }

      const heldToDeduct = Number(
        Number(escrow.held_amount || 0) > 0 ? escrow.held_amount : escrow.net_amount || 0
      );

      if (heldToDeduct > 0) {
        const { data: sellerProf } = await admin
          .from("profiles")
          .select("id, escrow_balance")
          .eq("id", order.seller_id)
          .maybeSingle();

        if (sellerProf) {
          const currentEscrowBal = Number(sellerProf.escrow_balance || 0);
          const nextEscrowBal = Math.max(0, Number((currentEscrowBal - heldToDeduct).toFixed(2)));
          await admin
            .from("profiles")
            .update({ escrow_balance: nextEscrowBal, updated_at: nowIso })
            .eq("id", order.seller_id);
        }

        await admin.from("escrow_transactions").insert({
          escrow_id: escrow.id,
          action_type: "refund_to_buyer",
          amount: heldToDeduct,
          balance_after: 0.0,
          performed_by: user.id,
          notes: `Manual buyer refund completed (Ref: ${cleanRef})${payload.note ? ` — ${payload.note}` : ""}`,
        });
      }

      await admin.from("notifications").insert({
        recipient_id: order.buyer_id,
        type: "order_update",
        title: `Refund Sent · Order #${order.order_number}`,
        message: `Your refund for Order #${order.order_number} has been sent manually (Ref: ${cleanRef}). Check your M-Pesa messages.`,
        action_url: `/orders/${order.id}`,
        is_read: false,
      });

      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ESCROW_MANUAL_REFUND_COMPLETED",
        resourceType: "escrow_accounts",
        resourceId: escrow.id,
        changes: {
          order_id: order.id,
          order_number: order.order_number,
          refund_reference: cleanRef,
          amount: heldToDeduct,
          note: payload.note || null,
        },
        req,
      });

      return NextResponse.json({
        success: true,
        message: `Marked Order #${order.order_number} refund completed (Ref: ${cleanRef}).`,
      });
    }

    if (payload.action === "cancel_abandoned_order") {
      const { data: order } = await admin
        .from("orders")
        .select("id, order_number, listing_id, buyer_id, status")
        .eq("id", payload.orderId)
        .maybeSingle();

      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }
      if (order.status !== "payment_pending") {
        return NextResponse.json(
          { error: `Only payment_pending orders can be cancelled (current status: ${order.status}).` },
          { status: 409 }
        );
      }

      const { data: completedPay } = await admin
        .from("payments")
        .select("id")
        .eq("order_id", order.id)
        .eq("status", "completed")
        .maybeSingle();

      if (completedPay) {
        return NextResponse.json(
          { error: "This order has a completed M-Pesa payment and cannot be cancelled as abandoned." },
          { status: 409 }
        );
      }

      const nowIso = new Date().toISOString();
      const { data: cancelled, error: cancelErr } = await admin
        .from("orders")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("id", order.id)
        .eq("status", "payment_pending")
        .select("id")
        .maybeSingle();

      if (cancelErr || !cancelled) {
        return NextResponse.json(
          { error: "Order state changed before cancellation completed." },
          { status: 409 }
        );
      }

      await admin
        .from("payments")
        .update({
          status: "failed",
          result_desc: payload.reason || "Order cancelled as abandoned by admin",
          updated_at: nowIso,
        })
        .eq("order_id", order.id)
        .eq("status", "pending");

      if (order.listing_id) {
        await admin
          .from("listings")
          .update({ status: "published", updated_at: nowIso })
          .eq("id", order.listing_id)
          .eq("status", "in_escrow");
      }

      revalidatePath("/browse");
      revalidatePublicHomepageCache();

      await admin.from("notifications").insert({
        recipient_id: order.buyer_id,
        type: "order_update",
        title: `Order #${order.order_number} Cancelled`,
        message:
          payload.reason ||
          "Your unpaid order expired and was cancelled so the squad could return to the marketplace.",
        action_url: `/orders/${order.id}`,
        is_read: false,
      });

      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ABANDONED_ORDER_CANCELLED",
        resourceType: "orders",
        resourceId: order.id,
        changes: { order_number: order.order_number, reason: payload.reason || null },
        req,
      });

      return NextResponse.json({
        success: true,
        message: `Cancelled Order #${order.order_number} and unlocked the listing.`,
      });
    }

    if (payload.action === "release_expired_escrow") {
      const { data: order } = await admin
        .from("orders")
        .select("id, order_number, status")
        .eq("id", payload.orderId)
        .maybeSingle();

      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 });
      }

      if (order.status === "seller_delivered" || order.status === "buyer_reviewing") {
        const { error: relErr } = await admin.rpc("release_escrow_funds", {
          p_order_id: order.id,
          p_performed_by: user.id,
        });
        if (relErr) {
          return NextResponse.json({ error: relErr.message }, { status: 409 });
        }
      } else if (order.status === "recall_window") {
        const { error: remErr } = await admin.rpc("release_escrow_remainder", {
          p_order_id: order.id,
          p_performed_by: user.id,
        });
        if (remErr) {
          return NextResponse.json({ error: remErr.message }, { status: 409 });
        }
      } else {
        return NextResponse.json(
          { error: `Order #${order.order_number} is in ${order.status} and not eligible for release.` },
          { status: 409 }
        );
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
        message: `Escrow released for Order #${order.order_number}.`,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/admin/orders error:", err?.message);
    return NextResponse.json({ error: err?.message || "Order action failed" }, { status: 500 });
  }
}
