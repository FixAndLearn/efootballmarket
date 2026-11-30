import { NextRequest, NextResponse } from "next/server";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { checkRateLimit, claimIdempotencyKey, completeIdempotencyKey } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const registerAlertSchema = z.object({
  username: z.string().trim().min(2).max(50).optional(),
  email: z.string().email().max(120),
  phoneNumber: z.string().trim().max(24).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      );
    }

    const ip = getClientIp(req);
    const rate = await checkRateLimit(`reg_alert:${user.id}:${ip}`, 2, 600000);
    if (!rate.success) {
      return NextResponse.json({ success: false, error: "Rate limited" }, { status: 429 });
    }

    const json = await req.json();
    const parsed = registerAlertSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: "Invalid payload" }, { status: 400 });
    }

    if (user.email && parsed.data.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      return NextResponse.json(
        { success: false, error: "Email mismatch with authenticated session" },
        { status: 403 }
      );
    }

    const idempotencyKey = `reg_alert_sent:${user.id}`;
    const claim = await claimIdempotencyKey<{ success: boolean }>(
      idempotencyKey,
      60_000,
      86_400_000
    );
    if (claim.status === "cached") {
      return NextResponse.json({ success: true, deduplicated: true });
    }
    if (claim.status === "in_progress") {
      return NextResponse.json({ success: true, deduplicated: true });
    }

    await dispatchAdminWhatsAppAlert({
      eventType: "NEW_USER_REGISTERED",
      username: parsed.data.username || "New Gamer",
      userEmail: user.email || parsed.data.email,
      buyerPhone: parsed.data.phoneNumber || "",
    });

    await completeIdempotencyKey(idempotencyKey, claim.ownerToken, { success: true }, 86_400_000);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.warn("Register WhatsApp alert non-blocking error:", err.message);
    return NextResponse.json({ success: false }, { status: 200 });
  }
}
