import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getCallerProfileSafe } from "@/lib/security/adminApi";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { OrderService } from "@/services/orderService";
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
      const prof = await getCallerProfileSafe(supabase, user.id);
      const isAdmin = Boolean(
        prof && isUserAdmin(user.email, prof.role, prof.is_suspended)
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
 * There is no safe self-serve cancellation for Manual Till: a transfer can
 * arrive before any payment row or receipt claim. Keeping the order and
 * listing held is preferable to selling a potentially paid squad twice.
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
      return NextResponse.json({ error: "Please sign in to view this order." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    if (body?.action !== "cancel_unpaid") {
      return NextResponse.json({ error: "Unsupported order action." }, { status: 400 });
    }

    const client = hasServiceRoleKey() ? createAdminClient() : supabase;
    const { data: order, error } = await client.from("orders")
      .select("id, buyer_id, status").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    if (order.buyer_id !== user.id) {
      return NextResponse.json({ error: "Only the buyer can request this order's reconciliation." }, { status: 403 });
    }
    if (order.status !== "payment_pending") {
      return NextResponse.json({ error: "This order is no longer awaiting payment." }, { status: 409 });
    }

    return NextResponse.json({
      error: "Self-service cancellation is paused. A Manual Till transfer may have arrived without a receipt claim. Contact the Escrow Desk with your order number and any M-Pesa receipt; do not pay again.",
    }, { status: 409 });
  } catch (error: any) {
    console.error("Pending order reconciliation check failed:", error?.message || "Unknown error");
    return NextResponse.json({ error: "Could not verify this order. Please contact the Escrow Desk." }, { status: 503 });
  }
}
