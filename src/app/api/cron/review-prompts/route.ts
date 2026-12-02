import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { sendWhatsAppMessage } from "@/lib/whatsapp/cloudApi";
import { sendTransactionalEmail } from "@/lib/resend";

export const dynamic = "force-dynamic";

/** One prompt per confirmed handover. The DB claims each order before any
 * external delivery, so a failed read or overlapping cron run cannot spam a
 * buyer. A failed/uncertain delivery is left for operator review. */
const MAX_PER_RUN = 100;

function reviewLink(orderId: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";
  return `${base.replace(/\/$/, "")}/orders/${orderId}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] || char);
}

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
    }
    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: "Service role key required." }, { status: 503 });
    }

    const admin = createAdminClient();
    const minAge = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const { data: orders, error: ordersError, count: orderCount } = await admin
      .from("orders")
      .select("id, order_number, buyer_id, seller_id, status, updated_at", { count: "exact" })
      .in("status", ["recall_window", "completed"])
      .lte("updated_at", minAge)
      .order("updated_at", { ascending: false })
      .limit(MAX_PER_RUN);
    if (ordersError || !Array.isArray(orders) || orderCount !== orders.length) {
      // A server-side row cap or a backlog must not be presented as an empty
      // queue. Until prompt selection is paged, alert an operator rather than
      // repeatedly starving the older orders without any visible warning.
      return NextResponse.json({ error: "Review-prompt order queue is incomplete or over capacity; operator review needed." }, { status: 503 });
    }

    const results = {
      scanned: orders.length,
      prompted: 0,
      skipped_rated: 0,
      skipped_prompted: 0,
      failed: 0,
      errors: [] as string[],
    };
    if (orders.length === 0) return NextResponse.json({ success: true, ...results });

    const orderIds = orders.map((order) => order.id);
    const buyerIds = Array.from(new Set(orders.map((order) => order.buyer_id).filter(Boolean)));
    const [reviewsRes, auditRes, buyersRes] = await Promise.all([
      admin.from("reviews").select("order_id", { count: "exact" }).in("order_id", orderIds),
      admin.from("audit_logs").select("action, resource_id", { count: "exact" })
        .in("action", ["ORDER_SELLER_RATING", "ORDER_REVIEW_PROMPTED"])
        .in("resource_id", orderIds),
      buyerIds.length > 0
        ? admin.from("profiles").select("id, username, phone_number, email", { count: "exact" }).in("id", buyerIds)
        : Promise.resolve({ data: [] as any[], error: null, count: 0 }),
    ]);
    // Supabase returns data:null on a failed read. It does NOT mean that nobody
    // rated an order, nobody was prompted, or the buyer has no profile.
    if (reviewsRes.error || auditRes.error || buyersRes.error ||
        !Array.isArray(reviewsRes.data) || !Array.isArray(auditRes.data) || !Array.isArray(buyersRes.data) ||
        reviewsRes.count !== reviewsRes.data.length || auditRes.count !== auditRes.data.length ||
        buyersRes.count !== buyersRes.data.length) {
      console.error("[review-prompts] prerequisite read failed");
      return NextResponse.json({ error: "Review or prompt history could not be checked." }, { status: 500 });
    }

    const ratedIds = new Set<string>(reviewsRes.data.map((row: any) => String(row.order_id)));
    const promptedIds = new Set<string>();
    for (const log of auditRes.data) {
      const id = String(log.resource_id || "");
      if (log.action === "ORDER_SELLER_RATING") ratedIds.add(id);
      if (log.action === "ORDER_REVIEW_PROMPTED") promptedIds.add(id);
    }
    const buyers = new Map(buyersRes.data.map((buyer: any) => [buyer.id, buyer]));

    for (const order of orders) {
      if (ratedIds.has(order.id)) {
        results.skipped_rated += 1;
        continue;
      }
      if (promptedIds.has(order.id)) {
        results.skipped_prompted += 1;
        continue;
      }
      const buyer: any = buyers.get(order.buyer_id);
      if (!buyer) {
        results.failed += 1;
        results.errors.push(`Order ${order.id}: buyer profile unavailable`);
        continue;
      }

      // This service-only RPC rechecks status, reviews and the audit history
      // under a per-order transaction lock, then writes a durable marker. If
      // it fails, no notification or external message is sent.
      const { data: claimId, error: claimError } = await admin.rpc("claim_order_review_prompt", {
        p_order_id: order.id,
      });
      if (claimError || (claimId !== null && !/^[0-9a-f-]{36}$/i.test(String(claimId)))) {
        results.failed += 1;
        results.errors.push(`Order ${order.id}: prompt claim failed: ${claimError?.message || "invalid response"}`);
        continue;
      }
      if (!claimId) {
        results.skipped_prompted += 1;
        continue;
      }

      const link = reviewLink(order.id);
      const username = String(buyer.username || "there").slice(0, 80);
      const message =
        `Hi ${username}, your eFootballMarket order ${order.order_number} handover is confirmed. ` +
        `How did it go? Rate the seller in 30 seconds so the next buyer knows who is reliable: ${link}`;
      const channels: string[] = [];

      try {
        const { error } = await admin.from("notifications").insert({
          recipient_id: buyer.id,
          type: "review_request",
          title: "Rate your confirmed handover",
          message: `Order ${order.order_number} handover confirmed. Rate the seller to help other buyers.`,
          action_url: `/orders/${order.id}`,
          is_read: false,
        });
        if (error) console.warn("[review-prompts] in-app insert failed:", error.code, error.message);
        else channels.push("in_app");
      } catch {
        console.warn("[review-prompts] in-app insert could not be confirmed");
      }

      const phone = String(buyer.phone_number || "").replace(/[^0-9]/g, "");
      if (phone.length >= 9) {
        try {
          const sent = await sendWhatsAppMessage({ toPhone: phone, message });
          if (sent?.success && sent.provider !== "simulated_local") channels.push("whatsapp");
        } catch {
          // Optional transport; the in-app message is still independently usable.
        }
      }
      if (buyer.email) {
        try {
          const sent = await sendTransactionalEmail({
            to: buyer.email,
            subject: `How was your eFootballMarket order ${order.order_number}?`,
            html: `<p>Hi ${escapeHtml(username)},</p><p>Your squad handover for order <strong>${escapeHtml(String(order.order_number))}</strong> is confirmed. Please take 30 seconds to rate the seller — verified buyer reviews are what keep the marketplace safe.</p><p><a href="${escapeHtml(link)}">Rate this seller</a></p><p>— eFootballMarket</p>`,
            idempotencyKey: `review-prompt-${order.id}`,
          });
          if (sent?.success) channels.push("email");
        } catch {
          // Optional transport; the in-app message is still independently usable.
        }
      }

      // A failed update leaves the original claimed marker in place for manual
      // reconciliation. Do not retry an uncertain external send tomorrow.
      const delivered = channels.length > 0;
      const { data: recorded, error: auditError } = await admin.from("audit_logs")
        .update({ changes: {
          state: delivered ? "delivered" : "delivery_unconfirmed", delivered, channels,
        } })
        .eq("id", claimId).select("id").maybeSingle();
      if (auditError || !recorded) {
        results.failed += 1;
        results.errors.push(`Order ${order.id}: prompt delivery audit could not be updated`);
      } else if (delivered) {
        results.prompted += 1;
      } else {
        results.failed += 1;
        results.errors.push(`Order ${order.id}: no delivery channel was confirmed`);
      }
    }

    return NextResponse.json(
      { success: results.errors.length === 0, ...results },
      { status: results.errors.length === 0 ? 200 : 500 }
    );
  } catch (error: any) {
    console.error("review-prompts cron error:", error?.message);
    return NextResponse.json({ error: "Cron failed" }, { status: 500 });
  }
}
