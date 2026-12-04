import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const swapConfirmSchema = z.object({
  orderId: z.string().uuid(),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please sign in." }, { status: 401 });
    }

    const parsed = swapConfirmSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid Order ID is required." }, { status: 400 });
    }

    // The live release RPC has no swap-specific cash-top-up branch. Recording
    // confirmations that cannot safely settle would mislead both parties;
    // keep existing orders held for a dedicated dual-listing operator review.
    return NextResponse.json({
      error: "Swap confirmation is paused until both vault deliveries and the cash top-up can be settled atomically. Contact the Escrow Desk about this order.",
    }, { status: 409 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Could not confirm swap handover." },
      { status: 400 }
    );
  }
}
