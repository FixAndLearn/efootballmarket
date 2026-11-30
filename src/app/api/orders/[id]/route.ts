import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { OrderService } from "@/services/orderService";
import { checkRateLimit, claimIdempotencyKey, releaseIdempotencyKey } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { NextRequest, NextResponse } from "next/server";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const serviceRoleConfigured = hasServiceRoleKey();
    const primaryClient = serviceRoleConfigured ? adminSupabase : supabase;
    const orderService = new OrderService(primaryClient);
    const order = await orderService.getOrderById((await params).id);

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // Ensure the requester is either the buyer, the seller, or an admin
    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      const { data: prof, error: profileError } = await primaryClient
        .from("profiles")
        .select("role, is_suspended")
        .eq("id", user.id)
        .maybeSingle();
      const isAdmin = Boolean(
        !profileError && prof && isUserAdmin(user.email, prof.role, prof.is_suspended)
      );
      if (!isAdmin) {
        return NextResponse.json(
          { error: "Forbidden. You are not a party to this order." },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({ order });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * Cancel an order only while it is awaiting payment and has no payment attempt.
 * The shared order-payment lock serializes cancellation against STK initiation.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid order ID." }, { status: 400 });
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in again to cancel this order." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    if (body?.action !== "cancel_unpaid") {
      return NextResponse.json({ error: "Unsupported order action." }, { status: 400 });
    }

    const rate = await checkRateLimit(`cancel_order:${user.id}:${getClientIp(req)}`, 5, 60_000);
    if (!rate.success) {
      return NextResponse.json({ error: "Too many cancellation attempts. Please wait and try again." }, { status: 429 });
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: "Secure order cancellation is temporarily unavailable. Please contact support." }, { status: 503 });
    }
    const admin = createAdminClient();
    const lockKey = `order-payment:${id}`;
    const lock = await claimIdempotencyKey(lockKey, 300_000, 300_000);
    if (lock.status === "in_progress") {
      return NextResponse.json({ error: "A payment request is being processed. Wait for its result before cancelling." }, { status: 409 });
    }
    if (lock.status === "cached") {
      return NextResponse.json({ error: "A payment request has already been started for this order, so it cannot be cancelled here." }, { status: 409 });
    }

    try {
      const { data: order, error: orderError } = await admin
        .from("orders")
        .select("id, buyer_id, listing_id, status")
        .eq("id", id)
        .maybeSingle();
      if (orderError) throw orderError;
      if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
      if (order.buyer_id !== user.id) {
        return NextResponse.json({ error: "Only the buyer who created this order can cancel it." }, { status: 403 });
      }
      if (order.status !== "payment_pending") {
        return NextResponse.json({ error: "This order is no longer awaiting payment and cannot be cancelled." }, { status: 409 });
      }

      // Fail closed if any payment record exists. A provider callback can arrive
      // late even after an STK prompt appears to have been declined.
      const { data: payments, error: paymentsError } = await admin
        .from("payments")
        .select("id")
        .eq("order_id", id)
        .limit(1);
      if (paymentsError) throw paymentsError;
      if (payments?.length) {
        return NextResponse.json({
          error: "A payment attempt is on record, so self-cancellation is blocked to protect against a late M-Pesa settlement. Contact the Escrow Desk if the prompt was declined or cancelled.",
        }, { status: 409 });
      }

      const { data: escrow, error: escrowLookupError } = await admin
        .from("escrow_accounts")
        .select("id, escrow_state")
        .eq("order_id", id)
        .maybeSingle();
      if (escrowLookupError) throw escrowLookupError;
      if (!escrow || escrow.escrow_state !== "pending") {
        return NextResponse.json({ error: "The escrow state is not eligible for cancellation. Please contact support." }, { status: 409 });
      }

      const now = new Date().toISOString();
      const { data: cancelledEscrow, error: escrowUpdateError } = await admin
        .from("escrow_accounts")
        .update({ escrow_state: "cancelled", updated_at: now })
        .eq("id", escrow.id)
        .eq("escrow_state", "pending")
        .select("id")
        .maybeSingle();
      if (escrowUpdateError) throw escrowUpdateError;
      if (!cancelledEscrow) {
        return NextResponse.json({ error: "The escrow state changed. Refresh the page and try again." }, { status: 409 });
      }

      const { data: cancelledOrder, error: cancelError } = await admin
        .from("orders")
        .update({ status: "cancelled", updated_at: now })
        .eq("id", id)
        .eq("buyer_id", user.id)
        .eq("status", "payment_pending")
        .select("id")
        .maybeSingle();
      if (cancelError || !cancelledOrder) {
        const { error: rollbackError } = await admin
          .from("escrow_accounts")
          .update({ escrow_state: "pending", updated_at: new Date().toISOString() })
          .eq("id", escrow.id)
          .eq("escrow_state", "cancelled");
        if (rollbackError) console.error("Could not roll back escrow after cancelled-order race:", rollbackError.message);
        if (cancelError) throw cancelError;
        return NextResponse.json({ error: "The order changed before cancellation finished. Refresh and try again." }, { status: 409 });
      }

      if (order.listing_id) {
        const { error: releaseErr } = await admin.rpc("release_listing_reservation", {
          p_listing_id: order.listing_id,
          p_order_id: id,
        });
        if (releaseErr) {
          console.warn("Defensive reservation release notice:", releaseErr.message);
        }
      }

      return NextResponse.json({ success: true, status: "cancelled" });
    } finally {
      try {
        await releaseIdempotencyKey(lockKey, lock.ownerToken);
      } catch (releaseError) {
        console.warn("Order cancellation lock release notice:", releaseError instanceof Error ? releaseError.message : "unknown error");
      }
    }
  } catch (error: any) {
    console.error("Unpaid order cancellation failed:", error?.message || "Unknown error");
    return NextResponse.json({ error: "Could not cancel this unpaid order right now. Please try again or contact support." }, { status: 500 });
  }
}
