import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getClientIp } from "@/lib/security/guards";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { EscrowService } from "@/services/escrowService";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const deliverSchema = z.object({
  orderId: z.string().uuid(),
  konamiEmail: z.string().min(1, "Valid Konami ID email or username is required"),
  konamiPassword: z.string().min(4, "Password must be at least 4 characters"),
  backupCodes: z.string().optional(),
  transferInstructions: z.string().optional(),
  deliverySide: z.enum(["seller", "buyer"]).optional().default("seller"),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in to deliver credentials." },
        { status: 401 }
      );
    }

    const rate = await checkRateLimit(`escrow_deliver:${user.id}:${ip}`, 10, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many credential submission attempts. Please wait a minute." },
        { status: 429 }
      );
    }

    const json = await req.json();
    const parsed = deliverSchema.safeParse(json);

    if (!parsed.success) {
      const sanitizedIssues = parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      return NextResponse.json(
        { error: "Invalid delivery data", details: sanitizedIssues },
        { status: 400 }
      );
    }

    const primaryClient = hasServiceRoleKey() ? createAdminClient() : supabase;
    const escrowService = new EscrowService(primaryClient);

    await escrowService.submitDelivery({
      ...parsed.data,
      sellerId: user.id,
      sellerIp: ip === "unknown" ? undefined : ip,
    });

    return NextResponse.json({
      success: true,
      message: "Credentials encrypted and delivered successfully.",
    });
  } catch (error: any) {
    const safeMessage =
      typeof error?.message === "string" &&
      !error.message.includes("SELECT") &&
      !error.message.includes("INSERT")
        ? error.message
        : "Failed to process delivery credentials.";
    return NextResponse.json({ error: safeMessage }, { status: 400 });
  }
}
