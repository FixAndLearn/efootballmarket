import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { EscrowService } from "@/services/escrowService";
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

    const primaryClient = hasServiceRoleKey() ? createAdminClient() : supabase;
    const escrowService = new EscrowService(primaryClient);
    const result = await escrowService.confirmSwapSide(parsed.data.orderId, user.id);

    return NextResponse.json({
      success: true,
      ...result,
      message: result.bothConfirmed
        ? "Both traders confirmed! Swap escrow completed and top-up released."
        : "Your swap confirmation is locked. Waiting for your trade partner to confirm.",
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Could not confirm swap handover." },
      { status: 400 }
    );
  }
}
