import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { isKenyanMobileNumber } from "@/lib/utils/phone";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  gameDisplayName: z.string().trim().min(2).max(60),
  platform: z.enum(["android", "ios", "playstation", "steam", "xbox"]),
  sellerNote: z.string().trim().max(600).optional().default(""),
  agreesToLiveCheck: z.literal(true),
}).strict();

async function getAuthenticatedSeller() {
  const authClient = await createServerSupabaseClient();
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user) return { error: NextResponse.json({ error: "Sign in to request an EFM Trust Check." }, { status: 401 }) };
  if (!hasServiceRoleKey()) return { error: NextResponse.json({ error: "Verification requests are temporarily unavailable." }, { status: 503 }) };
  return { user, admin: createAdminClient() };
}

export async function GET() {
  try {
    const auth = await getAuthenticatedSeller();
    if ("error" in auth) return auth.error;
    const { user, admin } = auth;

    const [{ data: profile, error: profileError }, { data: requests, error: requestsError }] = await Promise.all([
      admin.from("profiles").select("id, username, phone_number, is_efm_trust_verified, is_suspended").eq("id", user.id).maybeSingle(),
      admin.from("seller_verification_requests").select("id, game_display_name, game_platform, seller_note, status, admin_note, created_at, reviewed_at, updated_at").eq("seller_id", user.id).order("created_at", { ascending: false }).limit(5),
    ]);

    if (profileError) throw profileError;
    if (requestsError) throw requestsError;
    if (!profile || profile.is_suspended) return NextResponse.json({ error: "Verification status is unavailable for this account." }, { status: 403 });
    return NextResponse.json({ profile, requests: requests || [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error: any) {
    console.error("Seller verification load failed:", error?.message);
    return NextResponse.json({ error: "Could not load your verification status." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthenticatedSeller();
    if ("error" in auth) return auth.error;
    const { user, admin } = auth;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: "Send JSON request details." }, { status: 415 });
    const text = await readBoundedRequestText(req, 1_400);
    if (text === null) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    let input: unknown;
    try { input = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid request details." }, { status: 400 }); }
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) {
      return NextResponse.json({ error: "Add your in-game display name, platform, and confirm the safe live-check terms." }, { status: 400 });
    }
    const rate = await checkRateLimit(`seller_trust_check:${user.id}:${getClientIp(req)}`, 3, 86_400_000);
    if (!rate.success) return NextResponse.json({ error: "You’ve reached today’s request limit. Please try again tomorrow." }, { status: 429 });

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, username, phone_number, is_efm_trust_verified, is_suspended")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return NextResponse.json({ error: "Your seller profile could not be found. Contact support." }, { status: 404 });
    if (profile.is_suspended) return NextResponse.json({ error: "This account cannot request a trust check." }, { status: 403 });
    if (profile.is_efm_trust_verified) return NextResponse.json({ error: "Your profile already has the EFM Trust-Checked badge." }, { status: 409 });

    const phone = String(profile.phone_number || "").trim();
    if (!phone || phone === "+254700000000" || !isKenyanMobileNumber(phone)) {
      return NextResponse.json({ error: "Add a valid M-Pesa/WhatsApp number in Profile Settings before applying." }, { status: 400 });
    }

    const { data: openRequest, error: openRequestError } = await admin
      .from("seller_verification_requests")
      .select("id, status")
      .eq("seller_id", user.id)
      .in("status", ["pending", "under_review", "needs_info"])
      .maybeSingle();
    if (openRequestError) throw openRequestError;
    if (openRequest?.status === "needs_info") {
      // Respond on the SAME case. A second row would leave the older
      // needs-info request stranded in the staff queue forever.
      const { data: updated, error: resubmitError } = await admin.from("seller_verification_requests")
        .update({ game_display_name: parsed.data.gameDisplayName, game_platform: parsed.data.platform,
          seller_note: parsed.data.sellerNote || null, status: "pending" })
        .eq("id", openRequest.id).eq("seller_id", user.id).eq("status", "needs_info")
        .select("id, game_display_name, game_platform, seller_note, status, created_at").maybeSingle();
      if (resubmitError) throw resubmitError;
      if (!updated) return NextResponse.json({ error: "This request changed. Refresh its status before retrying." }, { status: 409 });
      return NextResponse.json({ success: true, resubmitted: true, request: updated }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (openRequest) {
      return NextResponse.json({ error: "You already have a request in the review queue.", request: openRequest }, { status: 409 });
    }

    const { data: request, error: insertError } = await admin
      .from("seller_verification_requests")
      .insert({
        seller_id: user.id,
        game_display_name: parsed.data.gameDisplayName,
        game_platform: parsed.data.platform,
        seller_note: parsed.data.sellerNote || null,
        status: "pending",
      })
      .select("id, game_display_name, game_platform, seller_note, status, created_at")
      .single();
    if (insertError) {
      if (insertError.code === "23505") return NextResponse.json({ error: "A request is already waiting for review." }, { status: 409 });
      throw insertError;
    }

    return NextResponse.json({ success: true, request }, { status: 201 });
  } catch (error: any) {
    console.error("Seller verification submission failed:", error?.message);
    return NextResponse.json({ error: "Could not submit your request. Please try again." }, { status: 500 });
  }
}
