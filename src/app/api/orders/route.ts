import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OrderService } from "@/services/orderService";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Legacy order creation endpoint deprecated in favor of atomic M-Pesa checkout
 * (`/api/payments/direct-checkout`) which uses `reserve_listing_for_order`.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "Direct order creation moved to verified M-Pesa checkout (/pay/[listingId]).",
      deprecated: true,
    },
    { status: 410 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const role = (searchParams.get("role") as "buyer" | "seller") || "buyer";

    const primaryClient = hasServiceRoleKey() ? createAdminClient() : supabase;
    const orderService = new OrderService(primaryClient);
    const orders = await orderService.getUserOrders(user.id, role);

    return NextResponse.json({ orders });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
