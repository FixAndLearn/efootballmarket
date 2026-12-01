import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { createReferralToken, REFERRAL_COOKIE, REFERRAL_MAX_AGE_SECONDS, validReferralCode } from "@/lib/referrals/attribution";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const schema = z.object({ code: z.string().trim() }).strict();

/** Visiting an untrusted ref parameter does not establish attribution. A
 * valid, active inviter (or a delivered, private email invite) is resolved by
 * the server and signed into a host-only HttpOnly cookie before signup.
 */
export async function POST(req: NextRequest) {
  try {
    const rate = await checkRateLimit(`invite_capture:${getClientIp(req)}`, 30, 60_000);
    if (!rate.success) return respond({ error: "Too many invite checks. Wait a minute." }, 429);
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send an invite code in JSON." }, 415);
    const text = await readBoundedRequestText(req, 200);
    if (text === null) return respond({ error: "Invalid invite code." }, 413);
    let input: unknown;
    try { input = JSON.parse(text); } catch { return respond({ error: "Invalid invite code." }, 400); }
    const parsed = schema.safeParse(input);
    if (!parsed.success || !validReferralCode(parsed.data.code)) return respond({ error: "Invalid invite code." }, 400);
    if (!hasServiceRoleKey()) return respond({ error: "Invitation checks are temporarily unavailable." }, 503);
    const code = parsed.data.code.toLowerCase();
    const admin = createAdminClient();
    const { data: invited, error: inviteError } = await admin.from("user_invitations")
      .select("id, inviter_id, created_at").eq("code", code).eq("status", "sent")
      .is("joined_user_id", null).maybeSingle();
    if (inviteError) throw inviteError;
    const isFreshEmailInvite = invited && invited.created_at &&
      Date.parse(invited.created_at) > Date.now() - 30 * 24 * 60 * 60_000;
    let invitationId: string | null = null;
    let inviterId: string | null = null;
    if (isFreshEmailInvite) {
      invitationId = invited.id;
      inviterId = invited.inviter_id;
    } else if (!code.startsWith("inv_")) {
      const { data: profile, error } = await admin.from("profiles")
        .select("id").eq("username", code).eq("is_suspended", false).maybeSingle();
      if (error) throw error;
      inviterId = profile?.id || null;
    }
    if (!inviterId) {
      const response = respond({ error: "This invite is invalid, already used, or expired." }, 404);
      response.cookies.set(REFERRAL_COOKIE, "", { path: "/", maxAge: 0 });
      return response;
    }
    const { data: inviter, error: inviterError } = await admin.from("profiles")
      .select("username, is_suspended").eq("id", inviterId).maybeSingle();
    if (inviterError) throw inviterError;
    if (!inviter || inviter.is_suspended) return respond({ error: "This invitation is no longer available." }, 404);
    const response = respond({ valid: true, inviterName: inviter.username, isEmailInvite: Boolean(invitationId) });
    response.cookies.set(REFERRAL_COOKIE, createReferralToken({ inviterId, invitationId, capturedAt: Date.now() }), {
      httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:",
      path: "/", maxAge: REFERRAL_MAX_AGE_SECONDS,
    });
    return response;
  } catch (err: any) {
    console.warn("Invite capture unavailable:", err?.code);
    return respond({ error: "Could not verify this invitation right now. Please retry." }, 503);
  }
}
