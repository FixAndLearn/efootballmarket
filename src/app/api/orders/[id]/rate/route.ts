import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, isValidUuid } from "@/lib/security/guards";
import { isUserAdmin } from "@/lib/security/adminAuth";

export const dynamic = "force-dynamic";

const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(300).optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!isValidUuid((await params).id)) {
      return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ rated: false }, { status: 401 });
    }

    const client = hasServiceRoleKey() ? createAdminClient() : supabase;

    const { data: order } = await client
      .from("orders")
      .select("id, buyer_id, seller_id")
      .eq("id", (await params).id)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ rated: false }, { status: 404 });
    }

    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      const { data: prof, error: profileError } = await client
        .from("profiles")
        .select("role, is_suspended")
        .eq("id", user.id)
        .maybeSingle();
      const isAdmin = Boolean(
        !profileError && prof && isUserAdmin(user.email, prof.role, prof.is_suspended)
      );
      if (!isAdmin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    const { data: existingLog } = await client
      .from("audit_logs")
      .select("changes, created_at")
      .eq("action", "ORDER_SELLER_RATING")
      .eq("resource_id", (await params).id)
      .maybeSingle();

    if (existingLog) {
      const changes = (existingLog.changes as any) || {};
      return NextResponse.json({
        rated: true,
        rating: Number(changes.rating || 5),
        comment: changes.comment || "",
        createdAt: existingLog.created_at,
      });
    }

    return NextResponse.json({ rated: false });
  } catch {
    return NextResponse.json({ rated: false });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const orderId = (await params).id;
    if (!isValidUuid(orderId)) {
      return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
    }

    const ip = getClientIp(req);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in to rate this transaction." },
        { status: 401 }
      );
    }

    const rate = await checkRateLimit(`rate_order:${user.id}:${ip}`, 6, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many rating requests. Please wait a moment." },
        { status: 429 }
      );
    }

    const json = await req.json();
    const parsed = ratingSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Select a rating between 1 and 5 stars." },
        { status: 400 }
      );
    }

    const { rating, comment } = parsed.data;
    const client = hasServiceRoleKey() ? createAdminClient() : supabase;

    // 1. Verify order exists, is completed, and caller is the verified buyer
    const { data: order, error: orderErr } = await client
      .from("orders")
      .select("id, order_number, status, buyer_id, seller_id")
      .eq("id", orderId)
      .single();

    if (orderErr || !order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    if (order.buyer_id !== user.id) {
      return NextResponse.json(
        { error: "Only the verified buyer of this order can submit a seller rating." },
        { status: 403 }
      );
    }

    if (order.status !== "completed" && order.status !== "recall_window") {
      return NextResponse.json(
        { error: "Seller ratings unlock once you confirm squad handover (recall hold or completed)." },
        { status: 400 }
      );
    }

    // 2. Enforce the 1-rating-per-order invariant.
    //
    // This used to read audit_logs, which was only correct because the audit
    // row was written first and unconditionally. That ordering had a sharp
    // edge: if the reviews insert then failed, the buyer was permanently
    // locked out of rating that order -- the guard row existed, the review did
    // not, and there was no way to retry. The reviews table is the real source
    // of truth and carries UNIQUE(order_id), so we ask it directly.
    const { data: alreadyRated } = await client
      .from("reviews")
      .select("id")
      .eq("order_id", orderId)
      .maybeSingle();

    if (alreadyRated) {
      return NextResponse.json(
        { error: "You have already submitted a rating for this order." },
        { status: 409 }
      );
    }

    // Persist the review itself.
    //
    // This used to sit in a bare `try { ... } catch {}` labelled "non-blocking".
    // supabase-js does not throw on a failed write -- it resolves with
    // { data, error } -- so the catch block could never fire and ANY failure
    // here was invisible. The rolling average below still ran, which meant a
    // seller could accumulate a rating with no reviews table rows behind it:
    // an inflated trust signal with no audit trail.
    //
    // The review row is now the source of truth. If it cannot be written we
    // do not touch the seller's rating at all -- an honest zero beats a
    // fabricated average.
    const { data: review, error: reviewError } = await client
      .from("reviews")
      .insert({
        order_id: orderId,
        reviewer_id: user.id,
        seller_id: order.seller_id,
        rating,
        comment: comment || "",
      })
      .select("id")
      .single();

    if (reviewError) {
      // 23505 = unique_violation on reviews_order_id_key: this order was
      // already rated. Treat as a conflict rather than moving the average.
      const status = reviewError.code === "23505" ? 409 : 500;
      console.error("[rate] review insert failed:", reviewError.code, reviewError.message);
      return NextResponse.json(
        {
          error:
            reviewError.code === "23505"
              ? "This order has already been rated."
              : "Could not save the review, so the seller rating was left unchanged.",
        },
        { status }
      );
    }

    // Audit trail, written only now that the review definitely exists.
    // Non-fatal: losing an audit line must not undo a rating the buyer earned.
    const { error: auditError } = await client.from("audit_logs").insert({
      actor_id: user.id,
      action: "ORDER_SELLER_RATING",
      resource_type: "orders",
      resource_id: orderId,
      changes: {
        rating,
        comment: comment || null,
        seller_id: order.seller_id,
        order_number: order.order_number,
        review_id: (review as any)?.id ?? null,
      },
    });
    if (auditError) {
      console.warn("[rate] audit insert failed:", auditError.code, auditError.message);
    }

    // 3. Recompute the profile aggregate only when it can be updated safely.
    // The authenticated fallback intentionally lacks UPDATE grants for these
    // trust fields, and a failed aggregate read must never reset a seller's
    // existing score to a one-review average.
    let nextRating: number | null = null;
    let nextCount: number | null = null;
    let aggregateUpdated = false;

    if (hasServiceRoleKey()) {
      const { data: sellerProf, error: sellerProfileError } = await client
        .from("profiles")
        .select("seller_rating, total_reviews_count")
        .eq("id", order.seller_id)
        .maybeSingle();

      if (sellerProfileError || !sellerProf) {
        console.error("[rate] seller aggregate read failed; review was saved but aggregate was not changed.", sellerProfileError?.message);
      } else {
        const prevCount = Math.max(0, Number(sellerProf.total_reviews_count || 0));
        const prevRating = Math.max(0, Number(sellerProf.seller_rating || 0));
        nextCount = prevCount + 1;
        nextRating =
          Math.round(((prevRating * prevCount + rating) / nextCount) * 100) / 100;

        const { error: aggregateError } = await client
          .from("profiles")
          .update({
            seller_rating: nextRating,
            total_reviews_count: nextCount,
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.seller_id);

        if (aggregateError) {
          console.error("[rate] seller aggregate update failed; review was saved but aggregate remains unchanged.", aggregateError.message);
          nextRating = null;
          nextCount = null;
        } else {
          aggregateUpdated = true;
        }
      }
    } else {
      console.warn("[rate] service role unavailable; review saved without changing protected seller aggregates.");
    }

    // 4. Notify seller
    try {
      await client.from("notifications").insert({
        recipient_id: order.seller_id,
        type: "order_update",
        title: `New ${rating}/5 Seller Rating (#${order.order_number})`,
        message: comment
          ? `Buyer rated your handover ${rating}/5 stars: "${comment}"`
          : nextRating !== null
            ? `Buyer rated your squad handover ${rating}/5 stars. New overall rating: ${nextRating.toFixed(1)}.`
            : `Buyer rated your squad handover ${rating}/5 stars. The review was recorded.`,
        action_url: `/orders/${orderId}`,
        is_read: false,
      });
    } catch {
      // non-blocking
    }

    return NextResponse.json({
      success: true,
      rating,
      comment: comment || "",
      sellerNewRating: nextRating,
      sellerTotalReviews: nextCount,
      aggregateUpdated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to submit seller rating." },
      { status: 500 }
    );
  }
}
