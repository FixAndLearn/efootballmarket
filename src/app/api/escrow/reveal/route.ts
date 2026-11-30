import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { EscrowService } from "@/services/escrowService";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const revealSchema = z.object({
  orderId: z.string().uuid(),
  deliverySide: z.enum(["seller", "buyer"]).optional().default("seller"),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const json = await req.json();
    const parsed = revealSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const serviceRoleConfigured = hasServiceRoleKey();
    const primaryClient = serviceRoleConfigured ? adminSupabase : supabase;
    const escrowService = new EscrowService(primaryClient);
    const credentials = await escrowService.revealCredentials(
      parsed.data.orderId,
      user.id,
      parsed.data.deliverySide
    );

    return NextResponse.json({ success: true, credentials });
  } catch (error: any) {
    const safeMessage = typeof error?.message === "string" && !error.message.includes("SELECT") && !error.message.includes("INSERT")
      ? error.message
      : "Failed to reveal credentials.";
    return NextResponse.json({ error: safeMessage }, { status: 403 });
  }
}
