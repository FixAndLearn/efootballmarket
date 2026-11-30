import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { sendWhatsAppMessage } from "@/lib/whatsapp/cloudApi";
import { sendTransactionalEmail } from "@/lib/resend";

export const dynamic = "force-dynamic";

/**
 * Review prompt cron (`/api/cron/review-prompts`)
 *
 * Prompts buyers who have confirmed squad handover (`recall_window` or
 * `completed`) and have not rated yet. Uses batched reads to avoid N+1 DB calls.
 */

const MAX_PER_RUN = 100;

function reviewLink(orderId: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";
  return `${base.replace(/\/$/, "")}/orders/${orderId}`;
}

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET?.trim();

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: "Service role key required." }, { status: 503 });
    }

    const admin = createAdminClient();
    const now = new Date();
    const minAge = new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString();

    const { data: orders, error: ordersErr } = await admin
      .from("orders")
      .select("id, order_number, buyer_id, seller_id, status, updated_at")
      .in("status", ["recall_window", "completed"])
      .lte("updated_at", minAge)
      .order("updated_at", { ascending: false })
      .limit(MAX_PER_RUN);

    if (ordersErr) {
      return NextResponse.json({ error: ordersErr.message }, { status: 500 });
    }

    const orderList = orders || [];
    const results = {
      scanned: orderList.length,
      prompted: 0,
      skipped_rated: 0,
      skipped_prompted: 0,
      failed: 0,
    };
    if (orderList.length === 0) {
      return NextResponse.json({ success: true, ...results });
    }

    const orderIds = orderList.map((o) => o.id);
    const buyerIds = Array.from(new Set(orderList.map((o) => o.buyer_id).filter(Boolean)));

    const [reviewsRes, auditRes, buyersRes] = await Promise.all([
      admin.from("reviews").select("order_id").in("order_id", orderIds),
      admin
        .from("audit_logs")
        .select("action, resource_id")
        .in("action", ["ORDER_SELLER_RATING", "ORDER_REVIEW_PROMPTED"])
        .in("resource_id", orderIds),
      buyerIds.length > 0
        ? admin.from("profiles").select("id, username, phone_number, email").in("id", buyerIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const ratedIds = new Set<string>((reviewsRes.data || []).map((r: any) => String(r.order_id)));
    const promptedIds = new Set<string>();
    for (const log of auditRes.data || []) {
      const rid = String((log as any).resource_id || "");
      if (!rid) continue;
      if ((log as any).action === "ORDER_SELLER_RATING") ratedIds.add(rid);
      if ((log as any).action === "ORDER_REVIEW_PROMPTED") promptedIds.add(rid);
    }

    const buyerMap = new Map<string, any>();
    for (const b of buyersRes.data || []) {
      buyerMap.set(b.id, b);
    }

    for (const order of orderList) {
      if (ratedIds.has(order.id)) {
        results.skipped_rated += 1;
        continue;
      }
      if (promptedIds.has(order.id)) {
        results.skipped_prompted += 1;
        continue;
      }

      const buyer = buyerMap.get(order.buyer_id);
      if (!buyer) {
        results.failed += 1;
        continue;
      }

      const link = reviewLink(order.id);
      const message =
        `Hi ${buyer.username || "there"}, your eFootballMarket order ${order.order_number} handover is confirmed. ` +
        `How did it go? Rate the seller in 30 seconds so the next buyer knows who is reliable: ${link}`;

      let delivered = false;
      const { error: notifyError } = await admin.from("notifications").insert({
        recipient_id: buyer.id,
        type: "review_request",
        title: "Rate your confirmed handover",
        message: `Order ${order.order_number} handover confirmed. Rate the seller to help other buyers.`,
        action_url: `/orders/${order.id}`,
        is_read: false,
      });
      if (notifyError) {
        console.warn("[review-prompts] in-app insert failed:", notifyError.code, notifyError.message);
      } else {
        delivered = true;
      }

      const phone = String(buyer.phone_number || "").replace(/[^0-9]/g, "");
      if (phone.length >= 9) {
        try {
          const res = await sendWhatsAppMessage({ toPhone: phone, message });
          if (res?.success && res.provider !== "simulated_local") delivered = true;
        } catch {
          // non-fatal
        }
      }

      if (buyer.email) {
        try {
          const res = await sendTransactionalEmail({
            to: buyer.email,
            subject: `How was your eFootballMarket order ${order.order_number}?`,
            html: `<p>Hi ${buyer.username || "there"},</p><p>Your squad handover for order <strong>${order.order_number}</strong> is confirmed. Please take 30 seconds to rate the seller — verified buyer reviews are what keep the marketplace safe.</p><p><a href="${link}">Rate this seller</a></p><p>— eFootballMarket</p>`,
          });
          if (res?.success) delivered = true;
        } catch {
          // non-fatal
        }
      }

      try {
        await admin.from("audit_logs").insert({
          action: "ORDER_REVIEW_PROMPTED",
          resource_type: "orders",
          resource_id: order.id,
          changes: { delivered, channels: ["in_app", "whatsapp", "email"] },
        });
      } catch {
        // ignore
      }

      if (delivered) results.prompted += 1;
      else results.failed += 1;
    }

    return NextResponse.json({ success: true, ...results });
  } catch (error: any) {
    console.error("review-prompts cron error:", error?.message);
    return NextResponse.json({ error: "Cron failed" }, { status: 500 });
  }
}
